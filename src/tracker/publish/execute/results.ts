import { Array as Arr, Effect } from "effect"

import type { PlanStatus, WriteAction } from "@/domain/plan"
import type { IssueSummaryNode } from "@/linear/decode/issue"
import type {
  FailedPublishAction,
  PublishCreateNodePlan,
  PublishDryRunEdge,
  PublishDryRunNode,
  PublishDryRunResult,
  PublishEdgeResult,
  PublishErrorClassifier,
  PublishExecutionResult,
  PublishNodePlan,
  PublishNodePlanAction,
  PublishNodeResult,
  PublishNodeResultAction,
  PublishPlan,
  PublishPlanError,
  PublishReuseNodePlan,
} from "@/tracker/publish/model"

import { edgeStep, nodeStep } from "@/tracker/publish/model"

type NodeResults = ReadonlyMap<string, PublishNodeResult>

type MutableNodeResults = Map<string, PublishNodeResult>

type BatchTransition = {
  readonly nodes: MutableNodeResults
  readonly missing: readonly PublishCreateNodePlan[]
}

const initialNodeActions: Readonly<Record<PublishNodePlanAction, PublishNodeResultAction>> = {
  create: "pending",
  reuse: "reused",
}

const nodeFields = (node: PublishNodePlan) => ({
  key: node.key,
  kind: node.kind,
  title: node.title,
  id: node.id,
  identifier: node.existing?.identifier ?? null,
  parent: node.parent,
  labels: node.labels,
  priority: node.priority,
  state: node.state,
  assignee: node.assignee,
  body: node.body,
  changed: node.changed,
  changes: node.changes,
})

const plannedNodeResult = (node: PublishNodePlan): PublishDryRunNode => ({
  ...nodeFields(node),
  action: node.action,
})

const initialNodeResult = (node: PublishNodePlan): PublishNodeResult => ({
  ...nodeFields(node),
  action: initialNodeActions[node.action],
})

const batchKeys = (plan: PublishPlan): readonly (readonly string[])[] =>
  Arr.map(plan.batches, (batch) => Arr.map(batch, (node) => node.key))

const initialNodeResults = (plan: PublishPlan): MutableNodeResults =>
  new Map(Arr.map(plan.nodes, (node) => [node.key, initialNodeResult(node)] as const))

const plannedEdgeResults = (plan: PublishPlan): readonly PublishDryRunEdge[] =>
  Arr.map(plan.edges, (edge) => ({ from: edge.from, to: edge.to, action: edge.action }))

const initialEdgeResults = (plan: PublishPlan): PublishEdgeResult[] =>
  Arr.map(plan.edges, (edge) => ({ from: edge.from, to: edge.to, action: "pending" }))

const nodeResult = (nodes: NodeResults, key: string): Effect.Effect<PublishNodeResult> => {
  const result = nodes.get(key)
  return result === undefined
    ? Effect.die(`The publish result is missing the node ${key}.`)
    : Effect.succeed(result)
}

const nodesInOrder = Effect.fnUntraced(function* orderedNodes(
  plan: PublishPlan,
  nodes: NodeResults,
): Effect.fn.Return<readonly PublishNodeResult[]> {
  return yield* Effect.forEach(plan.nodes, (node) => nodeResult(nodes, node.key), {
    concurrency: 1,
  })
})

const applyBatchResponse = (
  nodes: NodeResults,
  batch: readonly PublishCreateNodePlan[],
  issues: readonly IssueSummaryNode[],
): BatchTransition => {
  const byId = new Map(Arr.map(issues, (issue) => [String(issue.id), issue] as const))
  const matched: { readonly node: PublishCreateNodePlan; readonly issue: IssueSummaryNode }[] = []
  const missing: PublishCreateNodePlan[] = []
  for (const node of batch) {
    const issue = byId.get(node.id)
    if (issue === undefined) {
      missing.push(node)
    } else {
      matched.push({ node, issue })
    }
  }
  const updated = new Map(nodes)
  for (const { node, issue } of matched) {
    updated.set(node.key, {
      ...nodeFields(node),
      id: String(issue.id),
      identifier: issue.identifier,
      priority: issue.priority,
      state: issue.state.name,
      assignee: issue.assignee?.id ?? null,
      labels: Arr.map(issue.labels.nodes, (label) => label.name),
      action: "created",
    })
  }
  for (const node of missing) {
    updated.set(node.key, { ...initialNodeResult(node), action: "failed" })
  }
  return { nodes: updated, missing }
}

const statusOfNode = (action: PublishNodeResult["action"]): PlanStatus | undefined => {
  if (action === "reused") {
    return "skipped"
  }
  return action === "created" ? "updated" : undefined
}

const statusOfEdge = (action: PublishEdgeResult["action"]): PlanStatus | undefined => {
  if (action === "skipped") {
    return "skipped"
  }
  return action === "created" ? "updated" : undefined
}

const actionsFrom = Effect.fnUntraced(function* publishActions(
  plan: PublishPlan,
  nodes: NodeResults,
  edges: readonly PublishEdgeResult[],
): Effect.fn.Return<readonly WriteAction[]> {
  const actions: WriteAction[] = []
  for (const node of plan.nodes) {
    const result = yield* nodeResult(nodes, node.key)
    const status = statusOfNode(result.action)
    if (status !== undefined) {
      actions.push(nodeStep(node, status))
    }
  }
  for (const [index, edge] of plan.edges.entries()) {
    const result = edges[index]
    if (result === undefined) {
      continue
    }
    const status = statusOfEdge(result.action)
    if (status !== undefined) {
      actions.push(edgeStep(edge, status))
    }
  }
  return actions
})

const changedFrom = Effect.fnUntraced(function* publishChanged(
  plan: PublishPlan,
  nodes: NodeResults,
  edges: readonly PublishEdgeResult[],
): Effect.fn.Return<readonly string[]> {
  const changed: string[] = []
  for (const node of plan.nodes) {
    const result = yield* nodeResult(nodes, node.key)
    if (result.action === "created") {
      changed.push(`node:${node.key}`)
    }
  }
  for (const [index, edge] of plan.edges.entries()) {
    if (edges[index]?.action === "created") {
      changed.push(`edge:${edge.to}:${edge.from}`)
    }
  }
  return changed
})

const changedReuse = (plan: PublishPlan): readonly PublishReuseNodePlan[] =>
  Arr.filter(
    plan.nodes,
    (node): node is PublishReuseNodePlan => node.action === "reuse" && node.changed,
  )

const changedReuseWarning = (plan: PublishPlan): string | null => {
  const nodes = changedReuse(plan)
  if (nodes.length === 0) {
    return null
  }
  const subject = nodes.length === 1 ? "node" : "nodes"
  const verb = nodes.length === 1 ? "differs" : "differ"
  const list = Arr.join(
    Arr.map(nodes, (node) => `${node.key} (${Arr.join(node.changes, ", ")})`),
    ", ",
  )
  return `The reused ${subject} ${list} ${verb} from the document. The stored values are kept. Use a new key to publish a changed node, or run \`rata issue apply\` to change the issue.`
}

const failureResult = Effect.fnUntraced(function* publishFailure(
  plan: PublishPlan,
  nodes: NodeResults,
  edges: readonly PublishEdgeResult[],
  failed: FailedPublishAction,
  cause: PublishPlanError,
  classifyError: PublishErrorClassifier,
): Effect.fn.Return<PublishExecutionResult> {
  const changed = yield* changedFrom(plan, nodes, edges)
  const actions = yield* actionsFrom(plan, nodes, edges)
  const ordered = yield* nodesInOrder(plan, nodes)
  return {
    action: "publish",
    status: "failed",
    changed,
    dryRun: false,
    snapshot: plan.snapshot,
    order: plan.order,
    batches: batchKeys(plan),
    actions,
    nodes: ordered,
    edges,
    warning: changedReuseWarning(plan),
    failed,
    cause: classifyError(cause),
  }
})

const dryRunPublish = (plan: PublishPlan): PublishDryRunResult => ({
  action: "publish",
  status: plan.changed.length === 0 ? "skipped" : "updated",
  changed: plan.changed,
  dryRun: true,
  snapshot: plan.snapshot,
  order: plan.order,
  batches: batchKeys(plan),
  actions: plan.actions,
  nodes: Arr.map(plan.nodes, plannedNodeResult),
  edges: plannedEdgeResults(plan),
  warning: changedReuseWarning(plan),
})

export {
  actionsFrom,
  applyBatchResponse,
  batchKeys,
  changedFrom,
  changedReuseWarning,
  dryRunPublish,
  failureResult,
  initialEdgeResults,
  initialNodeResults,
  type MutableNodeResults,
  nodeResult,
  nodesInOrder,
}
