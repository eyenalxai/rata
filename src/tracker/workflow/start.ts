import { Effect } from "effect"

import type { ResolvedContext } from "@/context/model"
import type { ApplyPlan, ApplyPlanError } from "@/tracker/plan"
import type { StartOptions, WorkflowDependencies } from "@/tracker/workflow/model"

import { TrackerError } from "@/domain/error"
import { stateByType } from "@/domain/workflow-state"
import { readApplySnapshot } from "@/tracker/apply"

const planStart = Effect.fn("IssueWorkflow.start")(function* planStartWork(
  dependencies: WorkflowDependencies,
  context: ResolvedContext,
  ref: string,
  options: StartOptions,
): Effect.fn.Return<ApplyPlan, ApplyPlanError> {
  const snapshot = yield* readApplySnapshot(dependencies.reader, ref)
  const viewer = context.viewer
  if (viewer === null) {
    return yield* new TrackerError({
      code: "auth",
      message: "The viewer is unknown.",
      hint: "Run `rata admin auth login` first.",
    })
  }
  const assignee = snapshot.assignee
  const heldByViewer = assignee?.id === viewer.id
  const heldByOther = assignee !== null && !heldByViewer
  if (heldByOther && options.take !== true) {
    return yield* new TrackerError({
      code: "conflict",
      message: `${snapshot.identifier} is held by ${assignee.name}.`,
      hint: "Pass --take to reassign it.",
    })
  }
  const claim = assignee === null || heldByOther
  const state = options.state ?? stateByType(context.states, "started")?.name
  if (state === undefined) {
    return yield* new TrackerError({
      code: "validation",
      message: "The team has no started state.",
      hint: "Set a started state in Linear, or pass --state.",
    })
  }
  return yield* dependencies.apply.plan(
    context,
    ref,
    { ...(claim ? { assignee: "me" } : null), state },
    { command: "start", snapshot },
  )
})

export { planStart }
