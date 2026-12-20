import { Schema } from "effect"

class AuthStoreError extends Schema.TaggedError<
  AuthStoreError,
  { readonly brand: unique symbol }
>()("AuthStoreError", {
  code: Schema.tag("auth"),
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export { AuthStoreError }
