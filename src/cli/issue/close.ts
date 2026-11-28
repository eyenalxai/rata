import { Effect, Option } from "effect"
import { Argument, Flag } from "effect/cli"

import { classifyApplyError } from "@/cli/error-report"
import { resolveIssueContext } from "@/cli/issue/context"
import { issueWriteShape, postWriteRead, writeOutput } from "@/cli/issue/write-output"
import { dryRunFlag } from "@/cli/output"
import { defineCommand, selectOutput } from "@/cli/spec"
import { parseRefOrFail } from "@/domain/issue-ref"
import { applyPlan, dryRunPlan } from "@/tracker/plan"
import { IssueWorkflow } from "@/tracker/workflow"

const closeSpec = defineCommand("close", {
  summary: "Close an issue and move it to a completed state",
  examples: [
    {
      command: "rata issue close RAT-42",
      description: "Close an issue",
    },
    {
      command: "echo 'Done in PR #12' | rata issue close RAT-42 --comment-file -",
      description: "Close an issue and post one comment",
    },
    {
      command: "rata issue close RAT-42 --force",
      description: "Close an issue that still has open children",
    },
  ],
  input: {
    ref: Argument.String("ref").pipe(
      Argument.withDescription("Issue reference: an identifier, a UUID, or a linear.app URL"),
    ),
    commentFile: Flag.String("comment-file").pipe(
      Flag.withDescription("Read the comment from a file. Use - for standard input"),
      Flag.optional,
    ),
    force: Flag.Boolean("force").pipe(
      Flag.withDescription("Close even when the issue has open children"),
      Flag.withDefault(false),
    ),
    dryRun: dryRunFlag,
  },
  control: (input) => ({ dryRun: input.dryRun, bodyFile: input.commentFile }),
  output: selectOutput(issueWriteShape),
  run: (input, control) =>
    Effect.gen(function* closeIssue() {
      yield* parseRefOrFail(input.ref)
      const context = yield* resolveIssueContext({ viewer: true })
      const body = yield* control.readBody
      const workflow = yield* IssueWorkflow
      const plan = yield* workflow.close(context, input.ref, {
        comment: Option.getOrUndefined(body),
        force: input.force,
      })
      const result = control.dryRun
        ? dryRunPlan(plan)
        : yield* applyPlan(plan, { classifyError: classifyApplyError })
      const outcome = yield* postWriteRead(input.ref, result)
      return writeOutput(outcome)
    }),
})

export { closeSpec }
