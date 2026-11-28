import { Effect, Result } from "effect"

import type { TrackerError } from "@/domain/error"
import type { PlanStatus, WriteAction, WriteActionName } from "@/domain/plan"
import type { AssigneeInputError } from "@/tracker/error"
import type { IssueWorkingSetFull } from "@/tracker/model"
import type { IssueWriteApiError } from "@/tracker/write/model"

import { ConflictError } from "@/domain/conflict"

const applyCommands = ["apply", "relate", "comment", "start", "handoff", "close"] as const
type ApplyCommand = (typeof applyCommands)[number]

type ApplyStatus = PlanStatus | "failed"

type ApplyPlanError = AssigneeInputError | IssueWriteApiError | TrackerError

type ApplyErrorClassifier = (error: ApplyPlanError) => TrackerError

type FailedAction = {
  readonly action: WriteActionName
  readonly target: string
  readonly status: "failed"
  readonly changes: Readonly<Record<string, unknown>>
}

type ApplyStep = {
  readonly action: WriteActionName
  readonly target: string
  readonly status: PlanStatus
  readonly changes: Readonly<Record<string, unknown>>
  readonly changed: readonly string[]
  readonly actions: readonly WriteAction[]
  readonly execute: Effect.Effect<void, ApplyPlanError>
}

type ApplyPlan = {
  readonly action: ApplyCommand
  readonly identifier: string
  readonly snapshot: string
  readonly issue: IssueWorkingSetFull
  readonly steps: readonly ApplyStep[]
}

type ApplyResult = {
  readonly action: ApplyCommand
  readonly status: ApplyStatus
  readonly changed: readonly string[]
  readonly dryRun: boolean
  readonly snapshot: string
  readonly actions: readonly WriteAction[]
  readonly failed?: FailedAction | undefined
  readonly cause?: TrackerError | undefined
}

type ApplyOptions = {
  readonly classifyError: ApplyErrorClassifier
  readonly ifUnchanged?: string | undefined
}

const planStatus = (steps: readonly ApplyStep[]): PlanStatus =>
  steps.some((step) => step.status === "updated") ? "updated" : "skipped"

const checkSnapshot = (
  plan: ApplyPlan,
  ifUnchanged?: string,
): Effect.Effect<void, ConflictError> =>
  ifUnchanged === undefined || ifUnchanged === plan.snapshot
    ? Effect.void
    : Effect.fail(
        new ConflictError({
          expected: ifUnchanged,
          current: plan.snapshot,
          message: `${plan.identifier} changed since you read it.`,
        }),
      )

const dryRunPlan = (plan: ApplyPlan): ApplyResult => ({
  action: plan.action,
  status: planStatus(plan.steps),
  changed: plan.steps.flatMap((step) => (step.status === "updated" ? step.changed : [])),
  dryRun: true,
  snapshot: plan.snapshot,
  actions: plan.steps.flatMap((step) => step.actions),
})

const applyPlan = (
  plan: ApplyPlan,
  options: ApplyOptions,
): Effect.Effect<ApplyResult, ConflictError> =>
  Effect.gen(function* applyIssuePlan() {
    yield* checkSnapshot(plan, options.ifUnchanged)
    const actions: WriteAction[] = []
    const changed: string[] = []
    for (const step of plan.steps) {
      if (step.status === "skipped") {
        actions.push(...step.actions)
        continue
      }
      const outcome = yield* Effect.result(step.execute)
      if (Result.isFailure(outcome)) {
        return {
          action: plan.action,
          status: "failed",
          changed,
          dryRun: false,
          snapshot: plan.snapshot,
          actions,
          failed: {
            action: step.action,
            target: step.target,
            status: "failed",
            changes: step.changes,
          },
          cause: options.classifyError(outcome.failure),
        }
      }
      actions.push(...step.actions)
      changed.push(...step.changed)
    }
    return {
      action: plan.action,
      status: actions.some((action) => action.status === "updated") ? "updated" : "skipped",
      changed,
      dryRun: false,
      snapshot: plan.snapshot,
      actions,
    }
  })

export {
  type ApplyCommand,
  applyCommands,
  type ApplyErrorClassifier,
  type ApplyOptions,
  applyPlan,
  type ApplyPlan,
  type ApplyPlanError,
  type ApplyResult,
  type ApplyStatus,
  type ApplyStep,
  type FailedAction,
  checkSnapshot,
  dryRunPlan,
  planStatus,
}
