import { Array as Arr } from "effect"

import type { CommandOutput } from "@/cli/spec"
import type { TrackerError } from "@/domain/error"
import type { PublishEdgeBase, PublishNodeResultBase, PublishResult } from "@/tracker/publish/model"

import { exitCodeOf, toTrackerError } from "@/cli/error-report"
import { arrayField, objectField, scalarField } from "@/cli/field/shape"
import { applyResultShape } from "@/cli/issue/write-output"

const publishNodeShape = objectField({
  key: scalarField,
  kind: scalarField,
  title: scalarField,
  id: scalarField,
  identifier: scalarField,
  parent: scalarField,
  labels: arrayField(scalarField),
  priority: scalarField,
  state: scalarField,
  assignee: scalarField,
  body: scalarField,
  changed: scalarField,
  changes: arrayField(scalarField),
  action: scalarField,
})

const publishEdgeShape = objectField({
  from: scalarField,
  to: scalarField,
  action: scalarField,
})

const publishShape = objectField({
  order: arrayField(scalarField),
  batches: arrayField(arrayField(scalarField)),
  nodes: arrayField(publishNodeShape),
  edges: arrayField(publishEdgeShape),
  result: applyResultShape,
})

type PublicPublishError = {
  readonly code: string
  readonly message: string
  readonly hint: string | null
}

const publicResult = (result: PublishResult, report: TrackerError | undefined) => {
  const error: PublicPublishError | undefined =
    report === undefined
      ? undefined
      : { code: report.code, message: report.message, hint: report.hint }
  return {
    action: result.action,
    status: result.status,
    changed: result.changed,
    dryRun: result.dryRun,
    snapshot: result.snapshot,
    actions: result.actions,
    warning: result.warning,
    ...(result.failed === undefined ? {} : { failed: result.failed }),
    ...(error === undefined ? {} : { error }),
  }
}

const nodeLine = (node: PublishNodeResultBase & { readonly action: string }): string =>
  `  ${node.key}  ${node.identifier ?? "-"}  ${node.action}  ${node.title}${
    node.changed ? `  changed: ${Arr.join(node.changes, ", ")}` : ""
  }`

const edgeLine = (edge: PublishEdgeBase & { readonly action: string }): string =>
  `  ${edge.from} -> ${edge.to}  ${edge.action}`

const resultLines = (
  result: PublishResult,
  report: TrackerError | undefined,
): readonly string[] => [
  `result: ${result.status}${result.dryRun ? " (dry run)" : ""}`,
  `changed: ${result.changed.length === 0 ? "none" : Arr.join(result.changed, ", ")}`,
  ...(result.warning === null ? [] : [`warning: ${result.warning}`]),
  ...(result.failed === undefined || report === undefined
    ? []
    : [
        `failed: ${result.failed.action} ${result.failed.target}: ${report.code}: ${report.message}`,
      ]),
]

const publishOutput = (result: PublishResult): CommandOutput => {
  const report = result.cause === undefined ? undefined : toTrackerError(result.cause)
  return {
    kind: "resource",
    value: {
      order: result.order,
      batches: result.batches,
      nodes: result.nodes,
      edges: result.edges,
      result: publicResult(result, report),
    },
    text: [
      ...(result.order.length === 0 ? [] : [`order: ${Arr.join(result.order, " -> ")}`]),
      ...(result.batches.length === 0
        ? []
        : [
            `batches: ${Arr.join(
              Arr.map(result.batches, (batch) => Arr.join(batch, ", ")),
              " | ",
            )}`,
          ]),
      ...(result.nodes.length === 0 ? [] : ["nodes:", ...Arr.map(result.nodes, nodeLine)]),
      ...(result.edges.length === 0 ? [] : ["edges:", ...Arr.map(result.edges, edgeLine)]),
      "",
      ...resultLines(result, report),
    ],
    ...(report === undefined ? {} : { exitCode: exitCodeOf(report.code) }),
  }
}

export { publishOutput, publishShape }
