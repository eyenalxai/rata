import { describe, expect, test } from "bun:test"
import { Effect, Layer, Redacted, Schema } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"

import { LinearClient } from "@/api/client"
import { LinearInternalError } from "@/linear/errors"
import { LinearGateway } from "@/linear/gateway"
import { makeMutationRunner, mutationValue } from "@/tracker/write/mutation"

const MutationResponse = Schema.Struct({
  testMutation: Schema.Struct({
    success: Schema.Boolean,
    entity: Schema.NullOr(Schema.String),
  }),
})

const UnitMutationResponse = Schema.Struct({
  testUnit: Schema.Struct({ success: Schema.Boolean }),
})

const jsonResponse = (body: unknown): Response =>
  Response.json(body, { status: 200, headers: { "content-type": "application/json" } })

const layerFor = (handler: () => Response) => {
  const http = HttpClient.make((request) =>
    Effect.succeed(HttpClientResponse.fromWeb(request, handler())),
  )
  const gateway = LinearGateway.layer(() => Effect.succeed(Redacted.make("test-key"))).pipe(
    Layer.provide(Layer.succeed(HttpClient.HttpClient, http)),
  )
  return LinearClient.layer.pipe(Layer.provide(gateway))
}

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

const runMutation = (handler: () => Response) =>
  Effect.gen(function* runTestMutation() {
    const client = yield* LinearClient
    return yield* makeMutationRunner(client).run(mutationSpec)
  }).pipe(Effect.provide(layerFor(handler)))

const runMutationFailure = (handler: () => Response) =>
  runMutation(handler).pipe(Effect.flip, Effect.runPromise)

const runUnitFailure = (handler: () => Response) =>
  Effect.gen(function* runTestUnit() {
    const client = yield* LinearClient
    yield* makeMutationRunner(client).runUnit(unitSpec)
  }).pipe(Effect.provide(layerFor(handler)), Effect.flip, Effect.runPromise)

describe("mutation runner", () => {
  test("returns the entity from a successful payload", async () => {
    const entity = await runMutation(() =>
      jsonResponse({ data: { testMutation: { success: true, entity: "issue-1" } } }),
    ).pipe(Effect.runPromise)
    expect(entity).toBe("issue-1")
  })

  test("maps a false success to one coded error", async () => {
    const error = await runMutationFailure(() =>
      jsonResponse({ data: { testMutation: { success: false, entity: "issue-1" } } }),
    )
    expect(error).toBeInstanceOf(LinearInternalError)
    expect(error._tag).toBe("LinearInternalError")
    expect(error.code).toBe("internal")
    expect(error.message).toBe("Linear did not apply the test mutation.")
  })

  test("maps a null entity to the same error", async () => {
    const error = await runMutationFailure(() =>
      jsonResponse({ data: { testMutation: { success: true, entity: null } } }),
    )
    expect(error._tag).toBe("LinearInternalError")
    expect(error.message).toBe("Linear did not apply the test mutation.")
  })

  test("maps a false unit success to the same error", async () => {
    const error = await runUnitFailure(() =>
      jsonResponse({ data: { testUnit: { success: false } } }),
    )
    expect(error._tag).toBe("LinearInternalError")
    expect(error.message).toBe("Linear did not apply the unit mutation.")
  })
})
