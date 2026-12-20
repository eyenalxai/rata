import { Array as Arr, Schema, String as Str } from "effect"

import type { ErrorCode } from "@/domain/error"

import { ErrorCodeSchema } from "@/domain/error"

class LinearAuthError extends Schema.TaggedError<
  LinearAuthError,
  { readonly brand: unique symbol }
>()("LinearAuthError", {
  code: ErrorCodeSchema,
  message: Schema.String,
  status: Schema.optional(Schema.Finite),
  cause: Schema.optional(Schema.Defect()),
}) {}

class LinearGraphQLError extends Schema.TaggedError<
  LinearGraphQLError,
  { readonly brand: unique symbol }
>()("LinearGraphQLError", {
  code: ErrorCodeSchema,
  message: Schema.String,
  details: Schema.Array(Schema.String),
  cause: Schema.optional(Schema.Defect()),
}) {}

class LinearRateLimitError extends Schema.TaggedError<
  LinearRateLimitError,
  { readonly brand: unique symbol }
>()("LinearRateLimitError", {
  code: Schema.tag("rate_limited"),
  message: Schema.String,
  retryAfterSeconds: Schema.optional(Schema.Finite),
  cause: Schema.optional(Schema.Defect()),
}) {}

class LinearNetworkError extends Schema.TaggedError<
  LinearNetworkError,
  { readonly brand: unique symbol }
>()("LinearNetworkError", {
  code: Schema.tag("network"),
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

class LinearInternalError extends Schema.TaggedError<
  LinearInternalError,
  { readonly brand: unique symbol }
>()("LinearInternalError", {
  code: Schema.tag("internal"),
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

type LinearApiError =
  | LinearAuthError
  | LinearGraphQLError
  | LinearInternalError
  | LinearNetworkError
  | LinearRateLimitError

const isRetryableLinearError = (error: LinearApiError): boolean =>
  error._tag === "LinearRateLimitError" || error._tag === "LinearNetworkError"

const graphQLErrorCode = (messages: readonly string[]): ErrorCode => {
  const text = Str.toLowerCase(Arr.join(messages, " "))
  if (Str.includes("duplicate")(text) || Str.includes("already exists")(text)) {
    return "conflict"
  }
  if (Str.includes("not found")(text)) {
    return "not_found"
  }
  return "internal"
}

export {
  graphQLErrorCode,
  isRetryableLinearError,
  LinearAuthError,
  LinearGraphQLError,
  LinearInternalError,
  LinearNetworkError,
  LinearRateLimitError,
  type LinearApiError,
}
