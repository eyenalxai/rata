import { Effect, String as Str } from "effect"

import type { ResolvedContext } from "@/context/model"
import type { ApplyDocument } from "@/domain/apply"
import type { ApplyPlan, ApplyPlanError } from "@/tracker/plan"
import type { WorkflowDependencies } from "@/tracker/workflow/model"

import { TrackerError } from "@/domain/error"

const planHandoff = Effect.fn("IssueWorkflow.handoff")(function* planHandoffWork(
  dependencies: WorkflowDependencies,
  context: ResolvedContext,
  ref: string,
  document: ApplyDocument,
  pr: string,
): Effect.fn.Return<ApplyPlan, ApplyPlanError> {
  const url = Str.trim(pr)
  if (url.length === 0) {
    return yield* new TrackerError({
      code: "validation",
      message: "The handoff PR URL is empty.",
      hint: "Pass a GitHub pull request URL in the pr field.",
    })
  }
  return yield* dependencies.apply.plan(context, ref, document, { command: "handoff", pr: url })
})

export { planHandoff }
