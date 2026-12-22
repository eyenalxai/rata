import { Effect, Option } from "effect"

import type { PublicError } from "@/cli/error-report"
import type { CommandOutput } from "@/cli/spec"
import type { IssueReadDocument } from "@/tracker/model"
import type { ApplyPlan, ApplyResult } from "@/tracker/plan"
import type { IssueWorkingSetError } from "@/tracker/read"

import { writeActionShape } from "@/cli/action-shape"
import {
  errorReportOf,
  exitCodeOf,
  publicError,
  resultLines,
  toTrackerError,
} from "@/cli/error-report"
import { arrayField, objectField, scalarField } from "@/cli/field/shape"
import { formatReadDocument } from "@/cli/issue/format"
import { issueWorkingSetShape } from "@/cli/issue/shape"
import { TrackerError } from "@/domain/error"
import { applyPlan, checkSnapshot, dryRunPlan } from "@/tracker/plan"
import { IssueReader } from "@/tracker/read"

const failedActionShape = writeActionShape

const writeErrorShape = objectField({
  code: scalarField,
  message: scalarField,
  hint: scalarField,
})

const applyResultShape = objectField({
  action: scalarField,
  status: scalarField,
  changed: arrayField(scalarField),
  dryRun: scalarField,
  snapshot: scalarField,
  actions: arrayField(writeActionShape),
  failed: failedActionShape,
  error: writeErrorShape,
})

const issueWriteShape = objectField({
  issue: issueWorkingSetShape,
  result: applyResultShape,
  warning: scalarField,
})

type PublicWriteResult = Omit<ApplyResult, "cause"> & {
  readonly error?: PublicError | undefined
}

type WriteOutcome = {
  readonly result: ApplyResult
  readonly issue: Option.Option<IssueReadDocument>
  readonly warning: Option.Option<string>
}

type WritePlanInput = {
  readonly dryRun: boolean
  readonly ifUnchanged: Option.Option<string>
}

const publicResult = (result: ApplyResult, report: TrackerError | undefined): PublicWriteResult => {
  const error = publicError(report)
  return {
    action: result.action,
    status: result.status,
    changed: result.changed,
    dryRun: result.dryRun,
    snapshot: result.snapshot,
    actions: result.actions,
    ...(result.failed === undefined ? null : { failed: result.failed }),
    ...(error === undefined ? null : { error }),
  }
}

const writeOutput = (outcome: WriteOutcome): CommandOutput => {
  const { result } = outcome
  const report = errorReportOf(result.cause)
  const issue = Option.getOrNull(outcome.issue)
  const warning = Option.getOrNull(outcome.warning)
  return {
    kind: "resource",
    value: { issue, result: publicResult(result, report), warning },
    text: [
      ...(issue === null ? [] : [formatReadDocument(issue), ""]),
      ...resultLines(result, report),
      ...(warning === null ? [] : [`warning: ${warning}`]),
    ],
    ...(report === undefined ? null : { exitCode: exitCodeOf(report.code) }),
  }
}

const readIssue = (
  reader: IssueReader["Service"],
  ref: string,
): Effect.Effect<IssueReadDocument, TrackerError | IssueWorkingSetError> =>
  reader.workingSet([ref], { comments: false, mode: "working" }).pipe(
    Effect.flatMap((page) => {
      const issue = page.items[0]
      return issue === undefined
        ? Effect.fail(
            new TrackerError({
              code: "internal",
              message: `The read of ${ref} returned no issue.`,
              hint: null,
            }),
          )
        : Effect.succeed(issue)
    }),
  )

const postWriteRead = Effect.fn("IssueWrite.postWriteRead")(function* postWriteRead(
  ref: string,
  result: ApplyResult,
) {
  const reader = yield* IssueReader
  return yield* readIssue(reader, ref).pipe(
    Effect.match({
      onFailure: (error) => {
        const report = toTrackerError(error)
        return {
          result,
          issue: Option.none<IssueReadDocument>(),
          warning: Option.some(
            `The post-write read failed (${report.code}): ${report.message} The result stays authoritative; the issue is null.`,
          ),
        }
      },
      onSuccess: (document) => ({
        result,
        issue: Option.some(document),
        warning: Option.none<string>(),
      }),
    }),
  )
})

const runWritePlan = Effect.fn("IssueWrite.runWritePlan")(function* runWritePlan(
  ref: string,
  plan: ApplyPlan,
  control: WritePlanInput,
) {
  const ifUnchanged = Option.getOrUndefined(control.ifUnchanged)
  const result = control.dryRun
    ? yield* checkSnapshot(plan, ifUnchanged).pipe(Effect.as(dryRunPlan(plan)))
    : yield* applyPlan(plan, { ifUnchanged })
  const outcome = yield* postWriteRead(ref, result)
  return writeOutput(outcome)
})

export { applyResultShape, issueWriteShape, runWritePlan }
