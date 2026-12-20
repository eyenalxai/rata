import type { Effect } from "effect"

import type { ResolvedContext } from "@/context/model"
import type { ContextResolver } from "@/context/resolve"
import type { TrackerError } from "@/domain/error"
import type { TeamId } from "@/domain/id"
import type { PlanStatus, WriteAction } from "@/domain/plan"
import type { Priority } from "@/domain/priority"
import type { PublishDocument, PublishKind } from "@/domain/publish"
import type { LinearGatewayShape } from "@/linear/gateway"
import type { IssueSummary } from "@/tracker/model"
import type { IssueWriteFailure } from "@/tracker/write/model"
import type { makeIssueWriteResolvers } from "@/tracker/write/resolvers"

const publishBatchSize = 50

type PublishNodePlanBase = {
  readonly key: string
  readonly kind: PublishKind | null
  readonly title: string
  readonly id: string
  readonly parent: string | null
  readonly labels: readonly string[]
  readonly priority: Priority | null
  readonly state: string | null
  readonly assignee: string | null
  readonly body: string | null
  readonly changed: boolean
  readonly changes: readonly string[]
}

type PublishCreateNodePlan = PublishNodePlanBase & {
  readonly action: "create"
  readonly existing: null
  readonly input: Readonly<Record<string, unknown>>
}

type PublishReuseNodePlan = PublishNodePlanBase & {
  readonly action: "reuse"
  readonly existing: IssueSummary
  readonly input: null
}

type PublishNodePlan = PublishCreateNodePlan | PublishReuseNodePlan

type PublishEdgePlanAction = "create" | "skip"

type PublishEdgePlan = {
  readonly from: string
  readonly to: string
  readonly fromId: string
  readonly toId: string
  readonly action: PublishEdgePlanAction
}

type PublishPlan = {
  readonly action: "publish"
  readonly teamId: TeamId
  readonly snapshot: string | null
  readonly order: readonly string[]
  readonly nodes: readonly PublishNodePlan[]
  readonly edges: readonly PublishEdgePlan[]
  readonly batches: readonly (readonly PublishCreateNodePlan[])[]
  readonly changed: readonly string[]
  readonly actions: readonly WriteAction[]
}

type PublishNodePlanAction = "create" | "reuse"

type PublishNodeResultBase = {
  readonly key: string
  readonly kind: PublishKind | null
  readonly title: string
  readonly id: string
  readonly identifier: string | null
  readonly parent: string | null
  readonly labels: readonly string[]
  readonly priority: Priority | null
  readonly state: string | null
  readonly assignee: string | null
  readonly body: string | null
  readonly changed: boolean
  readonly changes: readonly string[]
}

type PublishDryRunNode = PublishNodeResultBase & {
  readonly action: PublishNodePlanAction
}

type PublishNodeResultAction = "created" | "reused" | "failed" | "pending"

type PublishNodeResult = PublishNodeResultBase & {
  readonly action: PublishNodeResultAction
}

type PublishDryRunEdge = {
  readonly from: string
  readonly to: string
  readonly action: PublishEdgePlanAction
}

type PublishEdgeResultAction = "created" | "skipped" | "failed" | "pending"

type PublishEdgeResult = {
  readonly from: string
  readonly to: string
  readonly action: PublishEdgeResultAction
}

type FailedPublishAction = {
  readonly action: "create" | "link"
  readonly target: string
  readonly status: "failed"
  readonly changes: Readonly<Record<string, unknown>>
}

type PublishResultBase = {
  readonly action: "publish"
  readonly status: "updated" | "skipped" | "failed"
  readonly changed: readonly string[]
  readonly snapshot: string | null
  readonly order: readonly string[]
  readonly batches: readonly (readonly string[])[]
  readonly actions: readonly WriteAction[]
  readonly warning: string | null
  readonly failed?: FailedPublishAction | undefined
  readonly cause?: TrackerError | undefined
}

type PublishExecutionResult = PublishResultBase & {
  readonly dryRun: false
  readonly nodes: readonly PublishNodeResult[]
  readonly edges: readonly PublishEdgeResult[]
}

type PublishDryRunResult = PublishResultBase & {
  readonly dryRun: true
  readonly nodes: readonly PublishDryRunNode[]
  readonly edges: readonly PublishDryRunEdge[]
}

type PublishResult = PublishExecutionResult | PublishDryRunResult

type PublishDependencies = {
  readonly gateway: LinearGatewayShape
  readonly contexts: ContextResolver["Service"]
  readonly resolvers: ReturnType<typeof makeIssueWriteResolvers>
}

type PublishPlanError = IssueWriteFailure | TrackerError

type PublishErrorClassifier = (error: PublishPlanError) => TrackerError

type IssuePublishShape = {
  readonly plan: (
    context: ResolvedContext,
    document: PublishDocument,
  ) => Effect.Effect<PublishPlan, PublishPlanError>
  readonly dryRun: (plan: PublishPlan) => PublishResult
  readonly execute: (
    plan: PublishPlan,
    classifyError: PublishErrorClassifier,
  ) => Effect.Effect<PublishResult>
}

const nodeStep = (node: PublishNodePlan, status: PlanStatus): WriteAction => ({
  action: node.action === "reuse" ? "reuse" : "create",
  target: node.key,
  status,
  changes: {
    kind: node.kind,
    title: node.title,
    parent: node.parent,
    id: node.id,
    priority: node.priority,
    state: node.state,
    assignee: node.assignee,
    changed: node.changed,
    fields: node.changes,
  },
})

const edgeStep = (edge: PublishEdgePlan, status: PlanStatus): WriteAction => ({
  action: "link",
  target: `${edge.to} <- ${edge.from}`,
  status,
  changes: {
    from: edge.from,
    to: edge.to,
    type: "blocks",
  },
})

export {
  edgeStep,
  type FailedPublishAction,
  type IssuePublishShape,
  type PublishCreateNodePlan,
  type PublishDependencies,
  type PublishDryRunEdge,
  type PublishDryRunNode,
  type PublishEdgePlan,
  type PublishEdgePlanAction,
  type PublishEdgeResult,
  type PublishEdgeResultAction,
  type PublishErrorClassifier,
  type PublishNodePlan,
  type PublishNodePlanAction,
  type PublishNodePlanBase,
  type PublishNodeResult,
  type PublishNodeResultAction,
  type PublishPlan,
  type PublishPlanError,
  type PublishResult,
  type PublishReuseNodePlan,
  publishBatchSize,
  nodeStep,
}
