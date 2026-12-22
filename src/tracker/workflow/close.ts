import { Array as Arr, Effect, String as Str } from "effect"
import { createHash } from "node:crypto"

import type { ResolvedContext } from "@/context/model"
import type { ApplyDocument } from "@/domain/apply"
import type { ApplyPlan, ApplyPlanError } from "@/tracker/plan"
import type { CloseOptions, WorkflowDependencies } from "@/tracker/workflow/model"

import { TrackerError } from "@/domain/error"
import { isClosedState, stateByType } from "@/domain/workflow-state"
import { readApplySnapshot } from "@/tracker/apply"

const closeDedupeKey = (body: string): string =>
  `close:${createHash("sha256").update(body).digest("hex")}`

const planClose = Effect.fn("IssueWorkflow.close")(function* planCloseWork(
  dependencies: WorkflowDependencies,
  context: ResolvedContext,
  ref: string,
  options: CloseOptions,
): Effect.fn.Return<ApplyPlan, ApplyPlanError> {
  const snapshot = yield* readApplySnapshot(dependencies.reader, ref)
  const comment = options.comment === undefined ? undefined : Str.trim(options.comment)
  if (comment !== undefined && comment.length === 0) {
    return yield* new TrackerError({
      code: "validation",
      message: "The close comment is empty.",
      hint: "Pass a non-empty comment, or omit the comment file.",
    })
  }
  const closed = isClosedState(snapshot.state.type)
  const openChildren = closed
    ? []
    : Arr.filter(snapshot.children, (child) => !isClosedState(child.state.type))
  if (openChildren.length > 0 && options.force !== true) {
    return yield* new TrackerError({
      code: "conflict",
      message: `${snapshot.identifier} has open children: ${Arr.join(
        Arr.map(openChildren, (child) => child.identifier),
        ", ",
      )}.`,
      hint: "Close the children first, or pass --force.",
    })
  }
  const state = closed ? undefined : stateByType(context.states, "completed")?.name
  if (!closed && state === undefined) {
    return yield* new TrackerError({
      code: "validation",
      message: "The team has no completed state.",
      hint: "Set a completed state in Linear.",
    })
  }
  const commentDocument =
    comment === undefined ? undefined : { body: comment, dedupeKey: closeDedupeKey(comment) }
  const document: ApplyDocument = {
    ...(state === undefined ? null : { state }),
    ...(commentDocument === undefined ? null : { comment: commentDocument }),
  }
  return yield* dependencies.apply.plan(context, ref, document, { command: "close", snapshot })
})

export { closeDedupeKey, planClose }
