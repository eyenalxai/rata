import { Effect, Option, String as Str } from "effect"

import type { ApplyDocument } from "@/domain/apply"
import type { CommentId } from "@/domain/id"
import type { WriteAction } from "@/domain/plan"
import type { IssueWorkingSetFull } from "@/tracker/model"
import type { ApplyPlanError, ApplyStep } from "@/tracker/plan"
import type { makeCommentWrites } from "@/tracker/write/comments"

import { dedupeCommentId } from "@/domain/comment"
import { TrackerError } from "@/domain/error"

type CommentDependencies = {
  readonly comments: ReturnType<typeof makeCommentWrites>
}

const validationError = (message: string, hint: string | null = null) =>
  new TrackerError({ code: "validation", message, hint })

const commentAction = (
  ref: string,
  status: "updated" | "skipped",
  commentId: CommentId,
): WriteAction => ({
  action: "comment-create",
  target: ref,
  status,
  changes: { commentId },
})

const planCommentStep = Effect.fn("IssueApply.planCommentStep")(function* planCommentWrite(
  dependencies: CommentDependencies,
  ref: string,
  snapshot: IssueWorkingSetFull,
  document: ApplyDocument,
): Effect.fn.Return<ApplyStep | null, ApplyPlanError> {
  const comment = document.comment
  if (comment === undefined) {
    return null
  }
  if (Str.trim(comment.body).length === 0) {
    return yield* validationError("The comment body is empty.")
  }
  const commentId = dedupeCommentId(snapshot.id, comment.dedupeKey)
  const existing = yield* dependencies.comments.findComment(commentId)
  const status = Option.isSome(existing) ? "skipped" : "updated"
  return {
    action: "comment-create",
    target: ref,
    status,
    changes: { dedupeKey: comment.dedupeKey, commentId },
    changed: status === "updated" ? ["comment"] : [],
    actions: [commentAction(ref, status, commentId)],
    execute:
      status === "skipped"
        ? Effect.void
        : dependencies.comments
            .commentCreate(ref, comment.body, { dedupeKey: comment.dedupeKey })
            .pipe(Effect.asVoid),
  }
})

export { planCommentStep }
