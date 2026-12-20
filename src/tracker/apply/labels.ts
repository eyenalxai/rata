import { Array as Arr, Effect, Option } from "effect"

import type { ResolvedContext } from "@/context/model"
import type { ApplyDocument } from "@/domain/apply"
import type { LabelId } from "@/domain/id"
import type { WriteAction } from "@/domain/plan"
import type { IssueWorkingSetFull } from "@/tracker/model"
import type { ApplyPlanError, ApplyStep } from "@/tracker/plan"
import type { makeIssueWriteResolvers } from "@/tracker/write/resolvers"

import { TrackerError } from "@/domain/error"

type LabelDependencies = {
  readonly resolvers: ReturnType<typeof makeIssueWriteResolvers>
}

type LabelPlan = {
  readonly action: "add-label" | "remove-label"
  readonly status: "updated" | "skipped"
  readonly name: string
  readonly id: LabelId
}

const validationError = (message: string, hint: string | null = null) =>
  new TrackerError({ code: "validation", message, hint })

const uniqueResolved = (
  values: readonly { readonly id: LabelId; readonly name: string }[],
): readonly { readonly id: LabelId; readonly name: string }[] => {
  const seen = new Set<string>()
  return Arr.filter(values, (value) => {
    if (seen.has(value.id)) {
      return false
    }
    seen.add(value.id)
    return true
  })
}

const planLabels = Effect.fn("IssueApply.planLabels")(function* planIssueLabels(
  dependencies: LabelDependencies,
  context: ResolvedContext,
  snapshot: IssueWorkingSetFull,
  document: ApplyDocument,
): Effect.fn.Return<readonly LabelPlan[], ApplyPlanError> {
  const add = document.labels?.add ?? []
  const remove = document.labels?.remove ?? []
  if (add.length === 0 && remove.length === 0) {
    return []
  }
  const resolvedAdd =
    add.length === 0
      ? []
      : yield* dependencies.resolvers
          .resolveIssueLabels(context, snapshot.id, add)
          .pipe(Effect.map(uniqueResolved))
  const resolvedRemove =
    remove.length === 0
      ? []
      : yield* dependencies.resolvers
          .resolveIssueLabels(context, snapshot.id, remove)
          .pipe(Effect.map(uniqueResolved))
  const removed = new Set(Arr.map(resolvedRemove, (label) => label.id))
  const conflict = Option.getOrUndefined(
    Arr.findFirst(resolvedAdd, (label) => removed.has(label.id)),
  )
  if (conflict !== undefined) {
    return yield* validationError(
      `The label ${conflict.name} cannot be added and removed in one document.`,
      "Remove it from one list.",
    )
  }
  const current = new Set(Arr.map(snapshot.labels, (label) => label.id))
  return [
    ...Arr.map(resolvedAdd, (label): LabelPlan => ({
      action: "add-label",
      status: current.has(label.id) ? "skipped" : "updated",
      name: label.name,
      id: label.id,
    })),
    ...Arr.map(resolvedRemove, (label): LabelPlan => ({
      action: "remove-label",
      status: current.has(label.id) ? "updated" : "skipped",
      name: label.name,
      id: label.id,
    })),
  ]
})

const labelAction = (ref: string, plan: LabelPlan): WriteAction => ({
  action: plan.action,
  target: ref,
  status: plan.status,
  changes: { label: plan.name },
})

const planLabelSteps = Effect.fn("IssueApply.planLabelSteps")(function* planLabelWrites(
  dependencies: LabelDependencies,
  context: ResolvedContext,
  ref: string,
  snapshot: IssueWorkingSetFull,
  document: ApplyDocument,
): Effect.fn.Return<readonly ApplyStep[], ApplyPlanError> {
  const plans = yield* planLabels(dependencies, context, snapshot, document)
  return Arr.map(plans, (plan) => ({
    action: plan.action,
    target: ref,
    status: plan.status,
    changes: { label: plan.name },
    changed: [`label:${plan.action === "add-label" ? "+" : "-"}${plan.name}`],
    actions: [labelAction(ref, plan)],
    execute:
      plan.status === "skipped"
        ? Effect.void
        : plan.action === "add-label"
          ? dependencies.resolvers.addLabel(snapshot.id, plan.id).pipe(Effect.asVoid)
          : dependencies.resolvers.removeLabel(snapshot.id, plan.id).pipe(Effect.asVoid),
  }))
})

export { planLabelSteps }
