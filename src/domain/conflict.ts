import { Schema } from "effect"

class ConflictError extends Schema.TaggedError<ConflictError, { readonly brand: unique symbol }>()(
  "ConflictError",
  {
    code: Schema.tag("conflict"),
    expected: Schema.String,
    current: Schema.String,
    message: Schema.String,
  },
) {}

export { ConflictError }
