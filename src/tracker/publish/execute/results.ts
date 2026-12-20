import { Array as Arr, Effect } from "effect"

import type { PlanStatus, WriteAction } from "@/domain/plan"
import type {
  FailedPublishAction,
  PublishEdgeResult,
  PublishErrorClassifier,
  PublishNodeResult,
  PublishPlan,
  PublishPlanError,
  PublishResult,
  PublishReuseNodePlan,
} from "@/tracker/publish/model"

import { edgeStep, nodeStep } from "@/tracker/publish/model"

type NodeResults = ReadonlyMap<string, PublishNodeResult>

type MutableNodeResults = Map<string, PublishNodeResult>

const initialNodeResult = (node: PublishPlan["nodes"][number]): PublishNodeResult => ({
  key: node.key,
  kind: node.kind,
  title: node.title,
  id: node.id,
  identifier: node.action === "reuse" ? node.existing.identifier : null,
  parent: node.parent,
  labels: node.labels,
  priority: node.priority,
  state: node.state,
  assignee: node.assignee,
  body: node.body,
  changed: node.changed,
  changes: node.changes,
  action: node.action,
})

const batchKeys = (plan: PublishPlan): readonly (readonly string[])[] =>
  Arr.map(plan.batches, (batch) => Arr.map(batch, (node) => node.key))

const initialNodeResults = (plan: PublishPlan): MutableNodeResults =>
  new Map(
    Arr.map(
      plan.nodes,
      (node) =>
        [
          node.key,
          {
            ...initialNodeResult(node),
            action: node.action === "reuse" ? "reused" : "create",
          },
        ] as const,
    ),
  )

const initialEdgeResults = (plan: PublishPlan): PublishEdgeResult[] =>
  Arr.map(plan.edges, (edge) => ({ from: edge.from, to: edge.to, action: edge.action }))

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
    const status = statusOfEdge(edges[index]?.action ?? "create")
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
): Effect.fn.Return<PublishResult> {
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

const dryRunPublish = (plan: PublishPlan): PublishResult => ({
  action: "publish",
  status: plan.changed.length === 0 ? "skipped" : "updated",
  changed: plan.changed,
  dryRun: true,
  snapshot: plan.snapshot,
  order: plan.order,
  batches: batchKeys(plan),
  actions: plan.actions,
  nodes: Arr.map(plan.nodes, initialNodeResult),
  edges: initialEdgeResults(plan),
  warning: changedReuseWarning(plan),
})

const markBatchFailed = Effect.fnUntraced(function* markPublishBatchFailed(
  nodes: NodeResults,
  batch: PublishPlan["batches"][number],
): Effect.fn.Return<MutableNodeResults> {
  const updated = new Map(nodes)
  for (const node of batch) {
    const current = yield* nodeResult(nodes, node.key)
    updated.set(node.key, { ...current, action: "failed" })
  }
  return updated
})

export {
  actionsFrom,
  batchKeys,
  changedFrom,
  changedReuseWarning,
  dryRunPublish,
  failureResult,
  initialEdgeResults,
  initialNodeResults,
  type MutableNodeResults,
  markBatchFailed,
  nodeResult,
  nodesInOrder,
}
