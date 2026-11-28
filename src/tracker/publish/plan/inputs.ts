import { Effect } from "effect"

import type { ResolvedContext } from "@/context/model"
import type { IssueId, TeamId } from "@/domain/id"
import type { Priority } from "@/domain/priority"
import type { PublishDocument, PublishNode } from "@/domain/publish"
import type { IssueSummary } from "@/tracker/model"
import type { PublishEdgePlan } from "@/tracker/publish/model"
import type { DraftNode } from "@/tracker/publish/plan/graph"
import type { ResolvedLabel } from "@/tracker/write/model"

import { priorityValue } from "@/domain/priority"
import { isNoneValue } from "@/tracker/write/model"

const defaultLabels = (document: PublishDocument, context: ResolvedContext): readonly string[] =>
  document.defaults?.labels ?? context.defaults.labels

const effectiveLabels = (
  node: PublishNode,
  document: PublishDocument,
  context: ResolvedContext,
): readonly string[] => [...defaultLabels(document, context), ...(node.labels ?? [])]

const effectivePriority = (
  node: PublishNode,
  document: PublishDocument,
  context: ResolvedContext,
): Priority | null => node.priority ?? document.defaults?.priority ?? context.defaults.priority

const contextAssignee = (context: ResolvedContext): string | undefined =>
  context.defaults.assignee ?? undefined

const effectiveAssignee = (
  node: PublishNode,
  document: PublishDocument,
  context: ResolvedContext,
): string | null | undefined => {
  if (node.assignee !== undefined) {
    return node.assignee
  }
  if (document.defaults?.assignee !== undefined) {
    return document.defaults.assignee
  }
  return contextAssignee(context)
}

const effectiveState = (node: PublishNode, document: PublishDocument): string | undefined =>
  node.state ?? document.defaults?.state

const resolvedNodeLabels = Effect.fnUntraced(function* resolveNodeLabels(
  node: PublishNode,
  document: PublishDocument,
  context: ResolvedContext,
  labels: ReadonlyMap<string, ResolvedLabel>,
): Effect.fn.Return<readonly ResolvedLabel[]> {
  const resolved: ResolvedLabel[] = []
  const seen = new Set<string>()
  for (const name of effectiveLabels(node, document, context)) {
    const label = labels.get(name.toLowerCase())
    if (label === undefined) {
      return yield* Effect.die(`The label ${name} was not resolved before the publish plan.`)
    }
    if (!seen.has(String(label.id))) {
      seen.add(String(label.id))
      resolved.push(label)
    }
  }
  return resolved
})

const sameNames = (left: readonly string[], right: readonly string[]): boolean => {
  const leftNames = new Set(left.map((name) => name.toLowerCase()))
  const rightNames = new Set(right.map((name) => name.toLowerCase()))
  return leftNames.size === rightNames.size && [...leftNames].every((name) => rightNames.has(name))
}

const expectedAssigneeId = (value: string, context: ResolvedContext): string | null | undefined => {
  if (isNoneValue(value)) {
    return null
  }
  return value.toLowerCase() === "me" ? context.viewer?.id : value
}

const changedFields = (
  draft: DraftNode,
  document: PublishDocument,
  context: ResolvedContext,
  existing: IssueSummary,
): readonly string[] => {
  const fields: string[] = []
  if (existing.title.trim() !== draft.node.title.trim()) {
    fields.push("title")
  }
  if ((existing.parent?.id ?? null) !== draft.parentId) {
    fields.push("parent")
  }
  if (
    !sameNames(
      effectiveLabels(draft.node, document, context),
      existing.labels.map((label) => label.name),
    )
  ) {
    fields.push("labels")
  }
  const priority = effectivePriority(draft.node, document, context) ?? "none"
  if (existing.priority !== priority) {
    fields.push("priority")
  }
  const state = effectiveState(draft.node, document)
  if (state !== undefined && existing.state.name.toLowerCase() !== state.toLowerCase()) {
    fields.push("state")
  }
  const assignee = effectiveAssignee(draft.node, document, context)
  if (assignee !== undefined) {
    const expected = assignee === null ? null : expectedAssigneeId(assignee, context)
    if (expected !== undefined && (existing.assignee?.id ?? null) !== expected) {
      fields.push("assignee")
    }
  }
  return fields
}

const createInput = Effect.fnUntraced(function* createPublishInput(
  draft: DraftNode,
  document: PublishDocument,
  context: ResolvedContext,
  teamId: TeamId,
  labels: readonly ResolvedLabel[],
  states: ReadonlyMap<string, string>,
  assignees: ReadonlyMap<string, string>,
): Effect.fn.Return<Readonly<Record<string, unknown>>> {
  const input: Record<string, unknown> = {
    id: draft.id,
    teamId,
    title: draft.node.title,
  }
  if (draft.node.body !== undefined && draft.node.body.length > 0) {
    input.description = draft.node.body
  }
  if (draft.parentId !== null) {
    input.parentId = draft.parentId
  }
  if (labels.length > 0) {
    input.labelIds = labels.map((label) => String(label.id))
  }
  const state = effectiveState(draft.node, document)
  if (state !== undefined) {
    const stateId = states.get(state.toLowerCase())
    if (stateId === undefined) {
      return yield* Effect.die(`The state ${state} was not resolved before the publish plan.`)
    }
    input.stateId = stateId
  }
  const assignee = effectiveAssignee(draft.node, document, context)
  if (assignee === null || (assignee !== undefined && isNoneValue(assignee))) {
    input.assigneeId = null
  } else if (assignee !== undefined) {
    const assigneeId = assignees.get(assignee)
    if (assigneeId === undefined) {
      return yield* Effect.die(`The assignee ${assignee} was not resolved before the publish plan.`)
    }
    input.assigneeId = assigneeId
  }
  const priority = effectivePriority(draft.node, document, context)
  if (priority !== null) {
    input.priority = priorityValue(priority)
  }
  return input
})

const makeEdges = Effect.fnUntraced(function* makePublishEdges(
  drafts: readonly DraftNode[],
  references: ReadonlyMap<string, IssueId>,
  existing: ReadonlyMap<string, IssueSummary>,
): Effect.fn.Return<readonly PublishEdgePlan[]> {
  const byKey = new Map(drafts.map((draft) => [draft.node.key, draft] as const))
  const edges: PublishEdgePlan[] = []
  const seen = new Set<string>()
  for (const draft of drafts) {
    const blocked = existing.get(draft.id)
    const present = new Set((blocked?.relations?.blockedBy ?? []).map((issue) => String(issue.id)))
    for (const blocker of draft.node.blockedBy ?? []) {
      const fromId = byKey.get(blocker)?.id ?? references.get(blocker)
      if (fromId === undefined) {
        return yield* Effect.die(`The blocker ${blocker} was not resolved before the publish plan.`)
      }
      const id = `${draft.id}\0${fromId}`
      if (seen.has(id)) {
        continue
      }
      seen.add(id)
      edges.push({
        from: blocker,
        to: draft.node.key,
        fromId,
        toId: draft.id,
        action: present.has(fromId) ? "skip" : "create",
      })
    }
  }
  return edges
})

export {
  changedFields,
  createInput,
  effectiveAssignee,
  effectiveLabels,
  effectivePriority,
  effectiveState,
  makeEdges,
  resolvedNodeLabels,
}
