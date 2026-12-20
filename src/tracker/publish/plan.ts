import { Array as Arr, Effect, Result } from "effect"

import type { ResolvedContext } from "@/context/model"
import type { PublishDocument } from "@/domain/publish"
import type { ResolvedAssignee } from "@/tracker/assignee"
import type {
  PublishCreateNodePlan,
  PublishDependencies,
  PublishNodePlan,
  PublishPlan,
  PublishPlanError,
} from "@/tracker/publish/model"
import type { DraftNode } from "@/tracker/publish/plan/graph"

import { TrackerError } from "@/domain/error"
import { publishOrder } from "@/domain/publish"
import { maxPageSize } from "@/linear/connection"
import { noneAssignee } from "@/tracker/assignee"
import { toSummary } from "@/tracker/model"
import { edgeStep, nodeStep, publishBatchSize } from "@/tracker/publish/model"
import {
  chunk,
  draftNodes,
  externalTokens,
  resolveReferences,
  toIssueRef,
  uniqueNames,
  uniqueValues,
} from "@/tracker/publish/plan/graph"
import {
  changedFields,
  createInput,
  effectiveAssignee,
  effectiveLabels,
  effectivePriority,
  effectiveState,
  makeEdges,
  resolvedNodeLabels,
} from "@/tracker/publish/plan/inputs"
import {
  readDocumentParent,
  resolveAssigneeMap,
  resolveLabelMap,
  resolveStateMap,
  resolveTeam,
} from "@/tracker/publish/plan/resolve"
import { requireTeamId } from "@/tracker/resolve"

const resolveDraftAssignee = (
  draft: DraftNode,
  document: PublishDocument,
  context: ResolvedContext,
  assignees: ReadonlyMap<string, ResolvedAssignee>,
): Effect.Effect<ResolvedAssignee | undefined> => {
  const raw = effectiveAssignee(draft.node, document, context)
  if (raw === undefined) {
    return Effect.undefined
  }
  if (raw === null) {
    return Effect.succeed(noneAssignee)
  }
  const resolved = assignees.get(raw)
  return resolved === undefined
    ? Effect.die(`The assignee ${raw} was not resolved before the publish plan.`)
    : Effect.succeed(resolved)
}

const makePublishPlan = Effect.fn("IssuePublish.plan")(function* planPublishDocument(
  dependencies: PublishDependencies,
  context: ResolvedContext,
  document: PublishDocument,
): Effect.fn.Return<PublishPlan, PublishPlanError> {
  const ordered = publishOrder(document.nodes)
  if (Result.isFailure(ordered)) {
    return yield* ordered.failure
  }
  const keys = new Set(Arr.map(document.nodes, (node) => node.key))
  if (document.parent !== undefined && keys.has(document.parent)) {
    return yield* new TrackerError({
      code: "validation",
      message: `The document parent ${document.parent} is a node key.`,
      hint: "Set the document parent to an existing issue reference.",
    })
  }
  const target = yield* resolveTeam(dependencies, context, document.team)
  const teamId = yield* requireTeamId(target)
  const parentSummary = yield* readDocumentParent(dependencies, document.parent)
  const tokens = Arr.filter(
    externalTokens(document.nodes, keys),
    (token) => token !== document.parent,
  )
  const resolvedReferences = yield* resolveReferences(dependencies, tokens)
  const references = new Map(resolvedReferences)
  if (document.parent !== undefined && parentSummary !== null) {
    references.set(document.parent, parentSummary.id)
  }
  const drafts = yield* draftNodes(
    document.nodes,
    ordered.success,
    keys,
    references,
    document.parent,
    teamId,
  )
  const refs = yield* Effect.forEach(drafts, (draft) => toIssueRef(draft.id), { concurrency: 1 })
  const existing = yield* dependencies.gateway.issue.list({
    after: null,
    ids: refs,
    include: "relations",
    limit: maxPageSize,
    all: true,
  })
  const existingById = new Map(
    Arr.map(existing.nodes, (node) => [String(node.id), toSummary(node)] as const),
  )
  const toCreate = Arr.filter(drafts, (draft) => !existingById.has(draft.id))
  const labelNames = uniqueNames(
    Arr.flatMap(toCreate, (draft) => effectiveLabels(draft.node, document, target)),
  )
  const stateNames = uniqueNames(
    Arr.flatMap(toCreate, (draft) => {
      const state = effectiveState(draft.node, document)
      return state === undefined ? [] : [state]
    }),
  )
  const assigneeValues = uniqueValues(
    Arr.filter(
      Arr.map(drafts, (draft) => effectiveAssignee(draft.node, document, target)),
      (assignee): assignee is string => assignee !== undefined && assignee !== null,
    ),
  )
  const labels = yield* resolveLabelMap(dependencies, target, labelNames)
  const states = yield* resolveStateMap(dependencies, target, stateNames)
  const assignees = yield* resolveAssigneeMap(dependencies, target, assigneeValues)
  const nodes = yield* Effect.forEach(
    drafts,
    (draft): Effect.Effect<PublishNodePlan> =>
      Effect.gen(function* planNode() {
        const assignee = yield* resolveDraftAssignee(draft, document, target, assignees)
        const found = existingById.get(draft.id)
        if (found !== undefined) {
          const changes = changedFields(draft, document, target, found, assignee)
          return {
            key: draft.node.key,
            kind: null,
            title: found.title,
            id: String(found.id),
            parent: found.parent?.identifier ?? null,
            labels: Arr.map(found.labels, (label) => label.name),
            priority: found.priority,
            state: found.state.name,
            assignee: found.assignee?.id ?? null,
            body: null,
            changed: changes.length > 0,
            changes,
            action: "reuse",
            existing: found,
            input: null,
          }
        }
        const nodeLabels = yield* resolvedNodeLabels(draft.node, document, target, labels)
        const input = yield* createInput(
          draft,
          document,
          target,
          teamId,
          nodeLabels,
          states,
          assignee,
        )
        return {
          key: draft.node.key,
          kind: draft.node.kind,
          title: draft.node.title,
          id: draft.id,
          parent: draft.parent,
          labels: Arr.map(nodeLabels, (label) => label.name),
          priority: effectivePriority(draft.node, document, target),
          state: effectiveState(draft.node, document) ?? null,
          assignee: effectiveAssignee(draft.node, document, target) ?? null,
          body: draft.node.body ?? null,
          changed: false,
          changes: [],
          action: "create",
          existing: null,
          input,
        }
      }),
    { concurrency: 1 },
  )
  const edges = yield* makeEdges(drafts, references, existingById)
  const createNodes = Arr.filter(
    nodes,
    (node): node is PublishCreateNodePlan => node.action === "create",
  )
  const changed = [
    ...Arr.map(
      Arr.filter(nodes, (node) => node.action === "create"),
      (node) => `node:${node.key}`,
    ),
    ...Arr.map(
      Arr.filter(edges, (edge) => edge.action === "create"),
      (edge) => `edge:${edge.to}:${edge.from}`,
    ),
  ]
  return {
    action: "publish",
    teamId,
    snapshot: parentSummary?.updatedAt ?? null,
    order: ordered.success,
    nodes,
    edges,
    batches: chunk(createNodes, publishBatchSize),
    changed,
    actions: [
      ...Arr.map(nodes, (node) => nodeStep(node, node.action === "create" ? "updated" : "skipped")),
      ...Arr.map(edges, (edge) => edgeStep(edge, edge.action === "create" ? "updated" : "skipped")),
    ],
  }
})

export { makePublishPlan }
