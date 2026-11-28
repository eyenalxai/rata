import { Effect, Option } from "effect"
import { Flag } from "effect/cli"

import { classifyPublishError } from "@/cli/error-report"
import { resolveIssueContext } from "@/cli/issue/context"
import { decodePublishDocument, emptyPublishDocument } from "@/cli/issue/document"
import { publishOutput, publishShape } from "@/cli/issue/publish/output"
import { dryRunFlag } from "@/cli/output"
import { defineCommand, selectOutput } from "@/cli/spec"
import { IssuePublish } from "@/tracker/publish"

const publishSpec = defineCommand("publish", {
  summary: "Create a graph of issues and blocking edges from one document",
  examples: [
    {
      command: "rata issue publish --file graph.json",
      description: "Create a parent, its children and their blocking edges",
    },
    {
      command: "rata issue publish --file - --dry-run < graph.json",
      description: "Print the node and edge plan without writing",
    },
    {
      command: "rata issue publish --file graph.json --dry-run",
      description: "Show what a retry would reuse, create or link",
    },
  ],
  input: {
    file: Flag.String("file").pipe(
      Flag.withDescription("Read the publish document from a file. Use - for standard input"),
    ),
    dryRun: dryRunFlag,
  },
  control: (input) => ({ dryRun: input.dryRun, bodyFile: Option.some(input.file) }),
  output: selectOutput(publishShape),
  run: (_input, control) =>
    Effect.gen(function* publishGraph() {
      if (Option.isNone(control.bodyFile)) {
        return yield* emptyPublishDocument()
      }
      const body = yield* control.readBody
      if (Option.isNone(body)) {
        return yield* emptyPublishDocument()
      }
      const document = yield* decodePublishDocument(body.value)
      const context = yield* resolveIssueContext({ viewer: true })
      const publisher = yield* IssuePublish
      const plan = yield* publisher.plan(context, document)
      const result = control.dryRun
        ? publisher.dryRun(plan)
        : yield* publisher.execute(plan, classifyPublishError)
      return publishOutput(result)
    }),
})

export { publishSpec }
