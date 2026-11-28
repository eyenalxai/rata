import type { HttpClient } from "effect/http"

import { Config, Duration, Effect, Redacted, Schema } from "effect"
import { HttpClientRequest } from "effect/http"

import type { LinearApiError } from "@/linear/errors"
import type { ClientSchema } from "@/linear/schema"

import { makeAttempt } from "@/linear/attempt"
import { Viewer } from "@/linear/decode/viewer"
import { viewerQuery } from "@/linear/documents/viewer"
import { isRetryableLinearError, LinearNetworkError } from "@/linear/errors"
import { maxRetries, retryPolicy } from "@/linear/retry"

const endpoint = "https://api.linear.app/graphql"

type LinearClientShape = {
  readonly execute: <S extends ClientSchema>(
    query: string,
    variables: Record<string, unknown>,
    data: S,
  ) => Effect.Effect<S["Type"], LinearApiError>
  readonly executeWithKey: <S extends ClientSchema>(
    apiKey: Redacted.Redacted,
    query: string,
    variables: Record<string, unknown>,
    data: S,
  ) => Effect.Effect<S["Type"], LinearApiError>
  readonly executeMutationAttempt: <S extends ClientSchema>(
    query: string,
    variables: Record<string, unknown>,
    data: S,
  ) => Effect.Effect<S["Type"], LinearApiError>
  readonly withKey: (apiKey: Redacted.Redacted) => LinearClientShape
  readonly viewer: Effect.Effect<Viewer, LinearApiError>
  readonly viewerWithKey: (apiKey: Redacted.Redacted) => Effect.Effect<Viewer, LinearApiError>
}

const requestTimeout: Effect.Effect<Duration.Duration> = Config.Duration(
  "RATA_LINEAR_TIMEOUT",
).pipe(Config.withDefault(Duration.seconds(30)), Effect.orDie)

const makeRequest = (
  apiKey: Redacted.Redacted,
  query: string,
  variables: Record<string, unknown>,
): HttpClientRequest.HttpClientRequest =>
  HttpClientRequest.post(endpoint).pipe(
    HttpClientRequest.setHeaders({
      authorization: Redacted.value(apiKey),
      "content-type": "application/json",
    }),
    HttpClientRequest.bodyJsonUnsafe({ query, variables }),
  )

const makeClient = (
  http: HttpClient.HttpClient,
  key: () => Effect.Effect<Redacted.Redacted, LinearApiError>,
): LinearClientShape => {
  const attempt = makeAttempt(http)

  const send = Effect.fn("LinearClient.send")(function* sendRequest<S extends ClientSchema>(
    request: HttpClientRequest.HttpClientRequest,
    data: S,
  ): Effect.fn.Return<S["Type"], LinearApiError> {
    const timeout = yield* requestTimeout
    return yield* attempt(request, data).pipe(
      Effect.timeoutOrElse({
        duration: timeout,
        orElse: () =>
          Effect.fail(
            new LinearNetworkError({
              message: `Linear did not respond within ${Duration.format(timeout)}.`,
            }),
          ),
      }),
    )
  })

  const executeWithKey = Effect.fn("LinearClient.executeWithKey")(function* executeQueryWithKey<
    S extends ClientSchema,
  >(
    apiKey: Redacted.Redacted,
    query: string,
    variables: Record<string, unknown>,
    data: S,
  ): Effect.fn.Return<S["Type"], LinearApiError> {
    return yield* send(makeRequest(apiKey, query, variables), data).pipe(
      Effect.retry({ while: isRetryableLinearError, times: maxRetries, schedule: retryPolicy }),
    )
  })

  const execute = Effect.fn("LinearClient.execute")(function* executeQuery<S extends ClientSchema>(
    query: string,
    variables: Record<string, unknown>,
    data: S,
  ): Effect.fn.Return<S["Type"], LinearApiError> {
    const apiKey = yield* key()
    return yield* executeWithKey(apiKey, query, variables, data)
  })

  const executeMutationAttempt = Effect.fn("LinearClient.executeMutationAttempt")(
    function* executeMutationAttemptRequest<S extends ClientSchema>(
      query: string,
      variables: Record<string, unknown>,
      data: S,
    ): Effect.fn.Return<S["Type"], LinearApiError> {
      const apiKey = yield* key()
      return yield* send(makeRequest(apiKey, query, variables), data)
    },
  )

  const viewer = execute(viewerQuery, {}, Schema.Struct({ viewer: Viewer })).pipe(
    Effect.map((data) => data.viewer),
    Effect.withSpan("LinearClient.viewer"),
  )

  const withKey = (apiKey: Redacted.Redacted): LinearClientShape =>
    makeClient(http, () => Effect.succeed(apiKey))

  const viewerWithKey = (apiKey: Redacted.Redacted) =>
    executeWithKey(apiKey, viewerQuery, {}, Schema.Struct({ viewer: Viewer })).pipe(
      Effect.map((data) => data.viewer),
      Effect.withSpan("LinearClient.viewerWithKey"),
    )

  return {
    execute,
    executeMutationAttempt,
    executeWithKey,
    viewer,
    viewerWithKey,
    withKey,
  }
}

export { type LinearClientShape, makeClient }
