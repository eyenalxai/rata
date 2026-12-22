import { Array as Arr, Effect, Schema, String as Str } from "effect"

import type { MutationRunner } from "@/linear/mutation"
import type { AttachGitHubPrVariables } from "@/linear/variables"
import type { IssueWorkingSetFull } from "@/tracker/model"
import type { ApplyPlanError, ApplyStep } from "@/tracker/plan"

import { TrackerError } from "@/domain/error"
import { mutationValue } from "@/linear/mutation"
import { attachGitHubPrMutation } from "@/tracker/write/documents"

const AttachPrResponse = Schema.Struct({
  attachmentLinkGitHubPR: Schema.Struct({
    success: Schema.Boolean,
    attachment: Schema.NullOr(Schema.Struct({ id: Schema.String })),
  }),
})

type PrDependencies = {
  readonly mutations: MutationRunner
}

const planPrStep = (
  dependencies: PrDependencies,
  ref: string,
  snapshot: IssueWorkingSetFull,
  url: string,
): Effect.Effect<ApplyStep, ApplyPlanError> => {
  const trimmed = Str.trim(url)
  if (trimmed.length === 0) {
    return Effect.fail(
      new TrackerError({
        code: "validation",
        message: "The handoff PR URL is empty.",
        hint: "Pass a GitHub pull request URL in the pr field.",
      }),
    )
  }
  const exists = Arr.some(snapshot.prs, (pr) => pr.url === trimmed)
  const status = exists ? "skipped" : "updated"
  return Effect.succeed({
    action: "pr-attach",
    target: ref,
    status,
    changes: { url: trimmed },
    changed: status === "updated" ? [`pr:${trimmed}`] : [],
    actions: [
      {
        action: "pr-attach",
        target: ref,
        status,
        changes: { url: trimmed },
      },
    ],
    execute:
      status === "skipped"
        ? Effect.void
        : dependencies.mutations
            .run({
              document: attachGitHubPrMutation,
              variables: { issueId: snapshot.id, url: trimmed } satisfies AttachGitHubPrVariables,
              response: AttachPrResponse,
              select: (data) =>
                mutationValue(
                  data.attachmentLinkGitHubPR.success,
                  data.attachmentLinkGitHubPR.attachment,
                ),
              message: "Linear did not attach the pull request.",
            })
            .pipe(Effect.asVoid),
  })
}

export { planPrStep }
