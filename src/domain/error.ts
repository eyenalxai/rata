import { Schema } from "effect"

import { JsonObject } from "@/domain/json"

const errorCodes = [
  "usage",
  "validation",
  "not_linked",
  "not_found",
  "ambiguous",
  "auth",
  "forbidden",
  "conflict",
  "rate_limited",
  "network",
  "internal",
] as const
type ErrorCode = (typeof errorCodes)[number]

const ErrorCodeSchema = Schema.Literals(errorCodes)

const CodedError = Schema.Struct({
  _tag: Schema.String,
  code: ErrorCodeSchema,
  message: Schema.String,
})
type CodedError = typeof CodedError.Type

class TrackerError extends Schema.TaggedError<TrackerError, { readonly brand: unique symbol }>()(
  "TrackerError",
  {
    code: ErrorCodeSchema,
    message: Schema.String,
    hint: Schema.NullOr(Schema.String),
    retryAfterSeconds: Schema.optional(Schema.Finite),
    details: Schema.optionalKey(JsonObject),
    cause: Schema.optional(Schema.Defect()),
  },
) {}

export { CodedError, type ErrorCode, ErrorCodeSchema, TrackerError }
