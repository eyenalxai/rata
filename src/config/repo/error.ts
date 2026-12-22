import { Schema } from "effect"

class RepoConfigError extends Schema.TaggedError<
  RepoConfigError,
  { readonly brand: unique symbol }
>()("RepoConfigError", {
  code: Schema.Literals(["internal", "conflict"]),
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

const describeQueryFailure =
  (action: string) =>
  (cause: unknown): RepoConfigError =>
    new RepoConfigError({
      code: "internal",
      message: `Could not ${action} the repository config.`,
      cause,
    })

const conflictFailure = (message: string): RepoConfigError =>
  new RepoConfigError({ code: "conflict", message })

export { conflictFailure, describeQueryFailure, RepoConfigError }
