import { Array as Arr, Effect, Schema } from "effect"

import type { IssueRef } from "@/domain/issue-ref"

import { parseRefOrFail } from "@/domain/issue-ref"

class IssueRefNotFoundError extends Schema.TaggedError<
  IssueRefNotFoundError,
  { readonly brand: unique symbol }
>()("IssueRefNotFoundError", {
  code: Schema.tag("not_found"),
  refs: Schema.Array(Schema.String),
  message: Schema.String,
}) {}

type IssueIdentity = {
  readonly id: string
  readonly identifier: string
}

const parseBatchRefs = Effect.fn("IssueBatch.parseRefs")(function* parseBatchRefs(
  refs: readonly string[],
) {
  const parsed = yield* Effect.forEach(refs, (ref) => parseRefOrFail(ref), { concurrency: 1 })
  return [...new Set(parsed)]
})

const requireBatchRefs = (
  requested: readonly IssueRef[],
  issues: readonly IssueIdentity[],
): Effect.Effect<void, IssueRefNotFoundError> => {
  const missing = Arr.filter(
    requested,
    (ref) => !Arr.some(issues, (issue) => issue.id === ref || issue.identifier === ref),
  )
  if (missing.length === 0) {
    return Effect.void
  }
  const names = Arr.join(missing, ", ")
  return Effect.fail(
    new IssueRefNotFoundError({
      refs: missing,
      message: missing.length === 1 ? `No issue matches ${names}.` : `No issues match ${names}.`,
    }),
  )
}

export { IssueRefNotFoundError, parseBatchRefs, requireBatchRefs }
