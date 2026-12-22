import { Array as Arr, Effect, Result } from "effect"

import type { IssueBatchCreateInput, IssueRelationCreateInput } from "@/linear/input"
import type { MutationRunner } from "@/linear/mutation"
import type { CreateRelationVariables, IssueBatchCreateVariables } from "@/linear/variables"
import type { MutableNodeResults } from "@/tracker/publish/execute/results"
import type { PublishExecutionResult, PublishPlan } from "@/tracker/publish/model"

import { TrackerError } from "@/domain/error"
import { CreateRelationResponse, IssueBatchCreateResponse } from "@/linear/decode/issue"
import { mutationValue } from "@/linear/mutation"
import { issueBatchCreateMutation } from "@/tracker/publish/documents"
import {
  actionsFrom,
  applyBatchResponse,
  batchKeys,
  changedFrom,
  changedReuseWarning,
  failureResult,
  initialEdgeResults,
  initialNodeResults,
  nodesInOrder,
} from "@/tracker/publish/execute/results"
import { createRelationMutation } from "@/tracker/write/documents"

const batchTarget = (batch: PublishPlan["batches"][number]): string =>
  Arr.join(
    Arr.map(batch, (node) => node.key),
    ", ",
  )

const executePublish = Effect.fn("IssuePublish.execute")(function* runPublish(
  mutations: MutationRunner,
  plan: PublishPlan,
): Effect.fn.Return<PublishExecutionResult> {
  let nodes: MutableNodeResults = initialNodeResults(plan)
  const edges = initialEdgeResults(plan)
  for (const batch of plan.batches) {
    const input: IssueBatchCreateInput = {
      issues: Arr.map(batch, (node) => node.input),
    }
    const outcome = yield* Effect.result(
      mutations.run({
        document: issueBatchCreateMutation,
        variables: { input } satisfies IssueBatchCreateVariables,
        response: IssueBatchCreateResponse,
        select: (data) =>
          mutationValue(data.issueBatchCreate.success, data.issueBatchCreate.issues),
        message: "Linear did not create the issue batch.",
      }),
    )
    if (Result.isFailure(outcome)) {
      nodes = applyBatchResponse(nodes, batch, []).nodes
      return yield* failureResult(
        plan,
        nodes,
        edges,
        {
          action: "create",
          target: batchTarget(batch),
          status: "failed",
          changes: { keys: Arr.map(batch, (node) => node.key) },
        },
        outcome.failure,
      )
    }
    const transition = applyBatchResponse(nodes, batch, outcome.success)
    nodes = transition.nodes
    if (transition.missing.length > 0) {
      return yield* failureResult(
        plan,
        nodes,
        edges,
        {
          action: "create",
          target: batchTarget(transition.missing),
          status: "failed",
          changes: { keys: Arr.map(transition.missing, (node) => node.key) },
        },
        new TrackerError({
          code: "internal",
          message: `The Linear batch response is missing the issue ${Arr.join(
            Arr.map(transition.missing, (node) => node.id),
            ", ",
          )}.`,
          hint: null,
        }),
      )
    }
  }
  for (let index = 0; index < plan.edges.length; index += 1) {
    const edge = plan.edges[index]
    const current = edges[index]
    if (edge === undefined || current === undefined) {
      continue
    }
    if (edge.action === "skip") {
      edges[index] = { ...current, action: "skipped" }
      continue
    }
    const input: IssueRelationCreateInput = {
      issueId: edge.fromId,
      relatedIssueId: edge.toId,
      type: "blocks",
    }
    const outcome = yield* Effect.result(
      mutations.runUnit({
        document: createRelationMutation,
        variables: { input } satisfies CreateRelationVariables,
        response: CreateRelationResponse,
        success: (data) => data.issueRelationCreate.success,
        message: "Linear did not create the blocking edge.",
      }),
    )
    if (Result.isFailure(outcome)) {
      edges[index] = { ...current, action: "failed" }
      return yield* failureResult(
        plan,
        nodes,
        edges,
        {
          action: "link",
          target: `${edge.to} <- ${edge.from}`,
          status: "failed",
          changes: { from: edge.from, to: edge.to, type: "blocks" },
        },
        outcome.failure,
      )
    }
    edges[index] = { ...current, action: "created" }
  }
  const changed = yield* changedFrom(plan, nodes, edges)
  const actions = yield* actionsFrom(plan, nodes, edges)
  const ordered = yield* nodesInOrder(plan, nodes)
  return {
    action: "publish",
    status: changed.length === 0 ? "skipped" : "updated",
    changed,
    dryRun: false,
    snapshot: plan.snapshot,
    order: plan.order,
    batches: batchKeys(plan),
    actions,
    nodes: ordered,
    edges,
    warning: changedReuseWarning(plan),
  }
})

export { executePublish }
