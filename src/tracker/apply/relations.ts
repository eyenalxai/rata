import { Array as Arr, Effect, Option } from "effect"

import type { ApplyDocument, ApplyRelations } from "@/domain/apply"
import type { IssueId } from "@/domain/id"
import type { WriteAction } from "@/domain/plan"
import type { RelationKind } from "@/domain/relation"
import type { MutationRunner } from "@/linear/mutation"
import type { CreateRelationVariables, DeleteRelationVariables } from "@/linear/variables"
import type { ApplyPlanOptions } from "@/tracker/apply/model"
import type { IssueWorkingSetFull } from "@/tracker/model"
import type { ApplyPlanError, ApplyStep } from "@/tracker/plan"
import type { makeIssueWriteResolvers } from "@/tracker/write/resolvers"

import { TrackerError } from "@/domain/error"
import { relationKindInfo } from "@/domain/relation"
import { CreateRelationResponse, DeleteRelationResponse } from "@/linear/decode/issue"
import { createRelationMutation, deleteRelationMutation } from "@/tracker/write/documents"
import { planRelationUnlinks } from "@/tracker/write/relation-plan"

type RelationDependencies = {
  readonly mutations: MutationRunner
  readonly resolvers: ReturnType<typeof makeIssueWriteResolvers>
}

type RelationChanges = {
  readonly blocks: readonly string[]
  readonly blockedBy: readonly string[]
  readonly related: readonly string[]
  readonly duplicate: readonly string[]
}

const validationError = (message: string, hint: string | null = null) =>
  new TrackerError({ code: "validation", message, hint })

const relationGroups = (relations: ApplyRelations | undefined): RelationChanges => ({
  blocks: relations?.blocks ?? [],
  blockedBy: relations?.blockedBy ?? [],
  related: relations?.related ?? [],
  duplicate: relations?.duplicate ?? [],
})

const relationTargets = (
  changes: RelationChanges,
): readonly { readonly kind: RelationKind; readonly target: string }[] => [
  ...Arr.map(changes.blocks, (target) => ({ kind: "blocks" as const, target })),
  ...Arr.map(changes.blockedBy, (target) => ({ kind: "blockedBy" as const, target })),
  ...Arr.map(changes.related, (target) => ({ kind: "related" as const, target })),
  ...Arr.map(changes.duplicate, (target) => ({ kind: "duplicate" as const, target })),
]

const existsInSnapshot = (
  snapshot: IssueWorkingSetFull,
  kind: RelationKind,
  targetId: IssueId,
): boolean => {
  const matches = (child: { readonly id: IssueId }): boolean =>
    String(child.id) === String(targetId)
  if (kind === "blocks") {
    return Arr.some(snapshot.relations.blocks, matches)
  }
  if (kind === "blockedBy") {
    return Arr.some(snapshot.relations.blockedBy, matches)
  }
  if (kind === "duplicate") {
    return Arr.some(snapshot.relations.duplicates, matches)
  }
  return Arr.some(snapshot.relations.related, matches)
}

const relationAction = (
  ref: string,
  kind: RelationKind,
  target: string,
  status: "updated" | "skipped",
): WriteAction => ({
  action: "relation-add",
  target: ref,
  status,
  changes: { relation: kind, issue: target },
})

const relationStep = (
  ref: string,
  kind: RelationKind,
  target: string,
  status: "updated" | "skipped",
  execute: Effect.Effect<void, ApplyPlanError>,
): ApplyStep => ({
  action: "relation-add",
  target: ref,
  status,
  changes: { relation: kind, issue: target },
  changed: status === "updated" ? [`relation:${kind}:${target}`] : [],
  actions: [relationAction(ref, kind, target, status)],
  execute,
})

const uniqueTargets = (
  targets: readonly {
    readonly kind: RelationKind
    readonly target: string
    readonly targetId: IssueId
  }[],
) => {
  const seen = new Set<string>()
  return Arr.filter(targets, (target) => {
    const key = `${target.kind}:${target.targetId}`
    if (seen.has(key)) {
      return false
    }
    seen.add(key)
    return true
  })
}

const additionSteps = Effect.fn("IssueApply.planRelationAdditions")(function* planRelationAdditions(
  dependencies: RelationDependencies,
  ref: string,
  snapshot: IssueWorkingSetFull,
  relations: ApplyRelations | undefined,
): Effect.fn.Return<readonly ApplyStep[], ApplyPlanError> {
  const changes = relationGroups(relations)
  if (relationTargets(changes).length === 0) {
    return []
  }
  const resolved = yield* dependencies.resolvers.resolveRelations(ref, changes)
  const targets = uniqueTargets(resolved.targets)
  const blocks = new Set(
    Arr.map(
      Arr.filter(targets, (target) => target.kind === "blocks"),
      (target) => target.targetId,
    ),
  )
  const cycle = Option.getOrUndefined(
    Arr.findFirst(targets, (target) => target.kind === "blockedBy" && blocks.has(target.targetId)),
  )
  if (cycle !== undefined) {
    return yield* validationError(
      `The issue cannot block and be blocked by ${cycle.target} in one document.`,
      "Remove one of the two relations.",
    )
  }
  const steps: ApplyStep[] = []
  for (const target of targets) {
    if (target.targetId === snapshot.id) {
      return yield* validationError("An issue cannot relate to itself.")
    }
    if (existsInSnapshot(snapshot, target.kind, target.targetId)) {
      steps.push(relationStep(ref, target.kind, target.target, "skipped", Effect.void))
      continue
    }
    const info = relationKindInfo[target.kind]
    steps.push(
      relationStep(
        ref,
        target.kind,
        target.target,
        "updated",
        dependencies.mutations.runUnit({
          document: createRelationMutation,
          variables: {
            input: {
              issueId: info.inverse ? target.targetId : snapshot.id,
              relatedIssueId: info.inverse ? snapshot.id : target.targetId,
              type: info.type,
            },
          } satisfies CreateRelationVariables,
          response: CreateRelationResponse,
          success: (data) => data.issueRelationCreate.success,
          message: "Linear did not apply the relation change.",
        }),
      ),
    )
  }
  return steps
})

const removalSteps = Effect.fn("IssueApply.planRelationRemovals")(function* planRelationRemovals(
  dependencies: RelationDependencies,
  ref: string,
  snapshot: IssueWorkingSetFull,
  relations: ApplyRelations | undefined,
): Effect.fn.Return<readonly ApplyStep[], ApplyPlanError> {
  const changes = relationGroups(relations)
  if (relationTargets(changes).length === 0) {
    return []
  }
  const resolved = yield* dependencies.resolvers.resolveRelations(ref, changes)
  const targets = uniqueTargets(resolved.targets)
  const current = yield* dependencies.resolvers.collectRelations(snapshot.id)
  const plans = planRelationUnlinks(targets, current.outgoing, current.incoming)
  const steps: ApplyStep[] = []
  for (const plan of plans) {
    if (plan.status === "skipped" || plan.relationIds.length === 0) {
      steps.push({
        action: "relation-remove",
        target: ref,
        status: "skipped",
        changes: { relation: plan.kind, issue: plan.target },
        changed: [],
        actions: [
          {
            action: "relation-remove",
            target: ref,
            status: "skipped",
            changes: { relation: plan.kind, issue: plan.target },
          },
        ],
        execute: Effect.void,
      })
      continue
    }
    for (const relationId of plan.relationIds) {
      steps.push({
        action: "relation-remove",
        target: ref,
        status: "updated",
        changes: { relation: plan.kind, issue: plan.target, relationId: String(relationId) },
        changed: [`relation:${plan.kind}:${plan.target}`],
        actions: [
          {
            action: "relation-remove",
            target: ref,
            status: "updated",
            changes: { relation: plan.kind, issue: plan.target },
          },
        ],
        execute: dependencies.mutations.runUnit({
          document: deleteRelationMutation,
          variables: { id: relationId } satisfies DeleteRelationVariables,
          response: DeleteRelationResponse,
          success: (data) => data.issueRelationDelete.success,
          message: "Linear did not remove the relation.",
        }),
      })
    }
  }
  return steps
})

const planRelationSteps = (
  dependencies: RelationDependencies,
  ref: string,
  snapshot: IssueWorkingSetFull,
  document: ApplyDocument,
  options: ApplyPlanOptions,
): Effect.Effect<readonly ApplyStep[], ApplyPlanError> =>
  options.removeRelations === true
    ? removalSteps(dependencies, ref, snapshot, document.relations)
    : additionSteps(dependencies, ref, snapshot, document.relations)

export { planRelationSteps }
