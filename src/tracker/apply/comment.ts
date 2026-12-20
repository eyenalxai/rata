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
  commentId: CommentId | undefined,
): WriteAction => ({
  action: "comment-create",
  target: ref,
  status,
  changes: commentId === undefined ? {} : { commentId },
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
  const commentId =
    comment.dedupeKey === undefined ? undefined : dedupeCommentId(snapshot.id, comment.dedupeKey)
  const existing =
    commentId === undefined ? Option.none() : yield* dependencies.comments.findComment(commentId)
  const status = Option.isSome(existing) ? "skipped" : "updated"
  return {
    action: "comment-create",
    target: ref,
    status,
    changes: {
      ...(comment.dedupeKey === undefined ? {} : { dedupeKey: comment.dedupeKey }),
      ...(commentId === undefined ? {} : { commentId }),
    },
    changed: status === "updated" ? ["comment"] : [],
    actions: [commentAction(ref, status, commentId)],
    execute:
      status === "skipped"
        ? Effect.void
        : dependencies.comments
            .commentCreate(ref, comment.body, {
              ...(comment.dedupeKey === undefined ? {} : { dedupeKey: comment.dedupeKey }),
              waitSeconds: 0,
            })
            .pipe(Effect.asVoid),
  }
})

export { planCommentStep }
