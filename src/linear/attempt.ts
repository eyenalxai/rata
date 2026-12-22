import type { HttpClient, HttpClientRequest } from "effect/http"

import { Array as Arr, Effect, Option, Schema, String as Str } from "effect"
import { HttpClientResponse } from "effect/http"

import type { LinearApiError } from "@/linear/errors"
import type { ClientSchema } from "@/linear/schema"

import { JsonValue } from "@/domain/json"
import {
  graphQLErrorCode,
  LinearAuthError,
  LinearGraphQLError,
  LinearNetworkError,
  LinearRateLimitError,
} from "@/linear/errors"

const GraphQLErrorPayload = Schema.Struct({ message: Schema.String })

const responseEnvelope = Schema.Struct({
  errors: Schema.optional(Schema.Array(GraphQLErrorPayload)),
  data: Schema.optionalKey(JsonValue),
})

const parseRetryAfter = (
  headers: Readonly<Record<string, string | undefined>> | undefined,
): number | undefined => {
  const value = headers?.["retry-after"]
  if (value === undefined) {
    return undefined
  }
  const seconds = Number(value)
  return Number.isFinite(seconds) ? seconds : undefined
}

type ErrorBodyRead =
  | { readonly _tag: "Body"; readonly text: string; readonly messages: readonly string[] }
  | { readonly _tag: "ReadFailure"; readonly cause: unknown }

const readErrorBody = Effect.fnUntraced(function* readErrorBody(
  response: HttpClientResponse.HttpClientResponse,
): Effect.fn.Return<ErrorBodyRead> {
  return yield* response.text.pipe(
    Effect.match({
      onFailure: (cause): ErrorBodyRead => ({ _tag: "ReadFailure", cause }),
      onSuccess: (raw): ErrorBodyRead => {
        const text = Str.trim(raw)
        if (text === "") {
          return { _tag: "Body", text, messages: [] }
        }
        const envelope = Schema.decodeOption(Schema.fromJsonString(responseEnvelope))(text)
        return {
          _tag: "Body",
          text,
          messages: Option.match(envelope, {
            onNone: () => [],
            onSome: (decoded) =>
              decoded.errors === undefined ? [] : Arr.map(decoded.errors, (error) => error.message),
          }),
        }
      },
    }),
  )
})

const errorBodyCause = (body: ErrorBodyRead): { readonly cause?: unknown } => {
  if (body._tag === "ReadFailure") {
    return { cause: body.cause }
  }
  return body.text === "" ? {} : { cause: body.text }
}

const errorBodyMessages = (body: ErrorBodyRead): readonly string[] =>
  body._tag === "Body" ? body.messages : []

const withServerMessages = (fallback: string, messages: readonly string[]): string =>
  messages.length === 0 ? fallback : `${fallback} ${Arr.join(messages, "; ")}`

const makeAttempt = (http: HttpClient.HttpClient) =>
  Effect.fn("LinearClient.attempt")(function* attemptRequest<S extends ClientSchema>(
    request: HttpClientRequest.HttpClientRequest,
    data: S,
  ): Effect.fn.Return<S["Type"], LinearApiError> {
    const response = yield* http
      .execute(request)
      .pipe(Effect.mapError((cause) => new LinearNetworkError({ message: cause.message, cause })))

    if (response.status >= 400) {
      const body = yield* readErrorBody(response)
      const messages = errorBodyMessages(body)
      const cause = errorBodyCause(body)
      if (response.status === 401 || response.status === 403) {
        const reason =
          response.status === 403 ? "Linear forbade this request." : "Linear rejected the API key."
        return yield* new LinearAuthError({
          code: response.status === 403 ? "forbidden" : "auth",
          message: withServerMessages(reason, messages),
          status: response.status,
          ...cause,
        })
      }
      if (response.status === 429) {
        return yield* new LinearRateLimitError({
          message: withServerMessages("Linear rate limit reached.", messages),
          retryAfterSeconds: parseRetryAfter(response.headers),
          ...cause,
        })
      }
      if (response.status >= 500) {
        return yield* new LinearNetworkError({
          message: `Linear returned HTTP ${response.status}.`,
          ...cause,
        })
      }
      return yield* new LinearGraphQLError({
        code: graphQLErrorCode(messages),
        message:
          messages.length === 0
            ? `Linear returned HTTP ${response.status}.`
            : Arr.join(messages, "; "),
        details: [...messages],
        ...cause,
      })
    }

    const envelope = yield* HttpClientResponse.schemaBodyJson(responseEnvelope)(response).pipe(
      Effect.mapError(
        (cause) =>
          new LinearGraphQLError({
            code: "internal",
            message: "Linear returned an unexpected response body.",
            details: [],
            cause,
          }),
      ),
    )
    if (envelope.errors !== undefined && envelope.errors.length > 0) {
      const details = Arr.map(envelope.errors, (error) => error.message)
      return yield* new LinearGraphQLError({
        code: graphQLErrorCode(details),
        message: Arr.join(details, "; "),
        details,
      })
    }
    if (envelope.data === undefined || envelope.data === null) {
      return yield* new LinearGraphQLError({
        code: "internal",
        message: "Linear returned no data.",
        details: [],
      })
    }
    return yield* Schema.decodeEffect(data)(envelope.data).pipe(
      Effect.mapError(
        (cause) =>
          new LinearGraphQLError({
            code: "internal",
            message: "Linear returned an unexpected response body.",
            details: [],
            cause,
          }),
      ),
    )
  })

export { makeAttempt }
