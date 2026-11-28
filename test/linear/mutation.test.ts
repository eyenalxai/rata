import type { Duration } from "effect"
import type { HttpClient } from "effect/http"

import { describe, expect, test } from "bun:test"
import { Clock, ConfigProvider, Effect, Fiber, Layer, Option, Redacted, Schema } from "effect"
import { HttpClient as HttpClientModule, HttpClientError, HttpClientResponse } from "effect/http"
import { TestClock } from "effect/testing"

import { makeClient } from "@/linear/client"
import { makeMutationRunner, mutationValue } from "@/linear/mutation"

const MutationResponse = Schema.Struct({
  testMutation: Schema.Struct({
    success: Schema.Boolean,
    entity: Schema.NullOr(Schema.String),
  }),
})

const UnitMutationResponse = Schema.Struct({
  testUnit: Schema.Struct({ success: Schema.Boolean }),
})

const jsonResponse = (
  body: unknown,
  status = 200,
  headers: Readonly<Record<string, string>> = {},
): Response =>
  Response.json(body, {
    status,
    headers: { "content-type": "application/json", ...headers },
  })

const key = () => Effect.succeed(Redacted.make("test-key"))

const httpFor = (handler: () => Response): HttpClient.HttpClient =>
  HttpClientModule.make((request) => Effect.succeed(HttpClientResponse.fromWeb(request, handler())))

const mutationSpec = {
  document: "mutation TestMutation { testMutation { success entity } }",
  variables: {},
  response: MutationResponse,
  select: (data: typeof MutationResponse.Type) =>
    mutationValue(data.testMutation.success, data.testMutation.entity),
  message: "Linear did not apply the test mutation.",
}

const unitSpec = {
  document: "mutation TestUnit { testUnit { success } }",
  variables: {},
  response: UnitMutationResponse,
  success: (data: typeof UnitMutationResponse.Type) => data.testUnit.success,
  message: "Linear did not apply the unit mutation.",
}

const runnerFor = (http: HttpClient.HttpClient) => makeMutationRunner(makeClient(http, key))

const runMutation = (http: HttpClient.HttpClient) => runnerFor(http).run(mutationSpec)

const runMutationFailure = (http: HttpClient.HttpClient) =>
  runMutation(http).pipe(Effect.flip, Effect.runPromise)

const runUnitFailure = (http: HttpClient.HttpClient) =>
  runnerFor(http).runUnit(unitSpec).pipe(Effect.flip, Effect.runPromise)

const clockedHttp = (retryAfter: string, times: number[]): HttpClient.HttpClient =>
  HttpClientModule.make((request) =>
    Effect.gen(function* recordRequest() {
      times.push(yield* Clock.currentTimeMillis)
      return HttpClientResponse.fromWeb(
        request,
        jsonResponse({ errors: [{ message: "slow down" }] }, 429, { "retry-after": retryAfter }),
      )
    }),
  )

const clockConfig = ConfigProvider.layer(
  ConfigProvider.fromEnvRecord({ RATA_LINEAR_TIMEOUT: "10 minutes" }),
)

const runClockedMutation = async (
  retryAfter: string,
  adjustment: Duration.Input,
  timeout: Duration.Input,
) => {
  const times: number[] = []
  const outcome = await Effect.gen(function* runClocked() {
    const fiber = yield* runMutation(clockedHttp(retryAfter, times)).pipe(
      Effect.flip,
      Effect.timeoutOption(timeout),
      Effect.forkChild,
    )
    yield* TestClock.adjust(adjustment)
    return yield* Fiber.join(fiber)
  }).pipe(Effect.provide(Layer.mergeAll(TestClock.layer(), clockConfig)), Effect.runPromise)
  return { outcome, times }
}

const expectRateLimit = (outcome: Option.Option<unknown>, retryAfterSeconds: number): void => {
  expect(Option.isSome(outcome)).toBe(true)
  if (Option.isSome(outcome)) {
    expect(outcome.value).toMatchObject({ _tag: "LinearRateLimitError", retryAfterSeconds })
  }
}

describe("mutation runner", () => {
  test("returns the entity from a successful payload", async () => {
    const entity = await runMutation(
      httpFor(() => jsonResponse({ data: { testMutation: { success: true, entity: "issue-1" } } })),
    ).pipe(Effect.runPromise)
    expect(entity).toBe("issue-1")
  })

  test("maps a false success to one coded error", async () => {
    const error = await runMutationFailure(
      httpFor(() =>
        jsonResponse({ data: { testMutation: { success: false, entity: "issue-1" } } }),
      ),
    )
    expect(error).toMatchObject({
      _tag: "LinearInternalError",
      code: "internal",
      message: "Linear did not apply the test mutation.",
    })
  })

  test("maps a null entity to the same error", async () => {
    const error = await runMutationFailure(
      httpFor(() => jsonResponse({ data: { testMutation: { success: true, entity: null } } })),
    )
    expect(error).toMatchObject({
      _tag: "LinearInternalError",
      message: "Linear did not apply the test mutation.",
    })
  })

  test("maps a false unit success to the same error", async () => {
    const error = await runUnitFailure(
      httpFor(() => jsonResponse({ data: { testUnit: { success: false } } })),
    )
    expect(error).toMatchObject({
      _tag: "LinearInternalError",
      message: "Linear did not apply the unit mutation.",
    })
  })

  test("does not retry a mutation after a 5xx", async () => {
    let calls = 0
    const error = await runMutationFailure(
      httpFor(() => {
        calls += 1
        return jsonResponse({ errors: [{ message: "boom" }] }, 500)
      }),
    )
    expect(error._tag).toBe("LinearNetworkError")
    expect(calls).toBe(1)
  })

  test("waits a short non-zero Retry-After before the next attempt", async () => {
    const { outcome, times } = await runClockedMutation("2", "1 minute", "1 minute")
    expectRateLimit(outcome, 2)
    expect(times).toEqual([0, 2000, 4000, 6000])
  })

  test("retries a mutation on a zero Retry-After", async () => {
    const { outcome, times } = await runClockedMutation("0", "1 minute", "1 minute")
    expectRateLimit(outcome, 0)
    expect(times).toEqual([0, 0, 0, 0])
  })

  test("retries a mutation at the 30-second cap", async () => {
    const { outcome, times } = await runClockedMutation("30", "2 minutes", "2 minutes")
    expectRateLimit(outcome, 30)
    expect(times).toEqual([0, 30_000, 60_000, 90_000])
  })

  test("fails a mutation above the 30-second cap without waiting", async () => {
    const { outcome, times } = await runClockedMutation("31", "2 minutes", "1 minute")
    expectRateLimit(outcome, 31)
    expect(times).toEqual([0])
  })

  test("returns the original error for a long Retry-After", async () => {
    const { outcome, times } = await runClockedMutation("3600", "2 minutes", "1 minute")
    expectRateLimit(outcome, 3600)
    expect(times).toEqual([0])
  })

  test("runs a transport failure once", async () => {
    let calls = 0
    const http = HttpClientModule.make((request) => {
      calls += 1
      return Effect.fail(
        new HttpClientError.HttpClientError({
          reason: new HttpClientError.TransportError({
            request,
            cause: new Error("socket closed"),
          }),
        }),
      )
    })
    const error = await runMutationFailure(http)
    expect(error._tag).toBe("LinearNetworkError")
    expect(calls).toBe(1)
  })

  test("runs a timed-out mutation once", async () => {
    let calls = 0
    const http = HttpClientModule.make(() => {
      calls += 1
      return Effect.never
    })
    const outcome = await Effect.gen(function* watchTimeout() {
      const fiber = yield* runMutation(http).pipe(
        Effect.flip,
        Effect.timeoutOption("1 minute"),
        Effect.forkChild,
      )
      yield* TestClock.adjust("2 minutes")
      return yield* Fiber.join(fiber)
    }).pipe(
      Effect.provide(
        Layer.mergeAll(
          TestClock.layer(),
          ConfigProvider.layer(ConfigProvider.fromEnvRecord({ RATA_LINEAR_TIMEOUT: "5 seconds" })),
        ),
      ),
      Effect.runPromise,
    )
    expect(Option.isSome(outcome)).toBe(true)
    if (Option.isSome(outcome)) {
      expect(outcome.value).toMatchObject({ _tag: "LinearNetworkError" })
    }
    expect(calls).toBe(1)
  })
})
