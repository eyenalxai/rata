import { Array as Arr, Effect, String as Str } from "effect"

import type { ApplyDocument } from "@/domain/apply"
import type { WriteAction } from "@/domain/plan"
import type { SectionEditAction } from "@/domain/section"
import type { MutationRunner } from "@/linear/mutation"
import type { UpdateIssueVariables } from "@/linear/variables"
import type { IssueWorkingSetFull } from "@/tracker/model"
import type { ApplyPlanError, ApplyStep } from "@/tracker/plan"

import { editSections } from "@/domain/body/section/batch"
import { UpdateIssueResponse } from "@/linear/decode/issue"
import { mutationValue } from "@/linear/mutation"
import { updateIssueMutation } from "@/tracker/write/documents"

type SectionDependencies = {
  readonly mutations: MutationRunner
}

const sectionAction = (ref: string, action: SectionEditAction, content: string): WriteAction => ({
  action: action.mode === "replace" ? "section-replace" : "section-append",
  target: ref,
  status: action.action === "skipped" ? "skipped" : "updated",
  changes: { heading: action.heading, content },
})

const planSectionStep = Effect.fn("IssueApply.planSectionStep")(function* planSectionWrite(
  dependencies: SectionDependencies,
  ref: string,
  snapshot: IssueWorkingSetFull,
  document: ApplyDocument,
): Effect.fn.Return<ApplyStep | null, ApplyPlanError> {
  const sections = document.sections
  if (sections === undefined || sections.length === 0) {
    return null
  }
  const edited = yield* Effect.fromResult(editSections(snapshot.description ?? "", sections))
  const contentByHeading = new Map(
    Arr.map(sections, (section): readonly [string, string] => [
      Str.trim(section.heading),
      section.content,
    ]),
  )
  const actions = Arr.map(edited.sections, (action) =>
    sectionAction(ref, action, contentByHeading.get(action.heading) ?? ""),
  )
  const changed = Arr.map(
    Arr.filter(edited.sections, (action) => action.action !== "skipped"),
    (action) => `section:${action.heading}`,
  )
  const status = changed.length === 0 ? "skipped" : "updated"
  return {
    action: "update-sections",
    target: ref,
    status,
    changes: {
      sections: Arr.map(
        Arr.filter(edited.sections, (action) => action.action !== "skipped"),
        (action) => ({ heading: action.heading, mode: action.mode }),
      ),
    },
    changed,
    actions,
    execute:
      status === "skipped"
        ? Effect.void
        : dependencies.mutations
            .run({
              document: updateIssueMutation,
              variables: {
                id: snapshot.id,
                input: { description: edited.body },
              } satisfies UpdateIssueVariables,
              response: UpdateIssueResponse,
              select: (data) => mutationValue(data.issueUpdate.success, data.issueUpdate.issue),
              message: "Linear did not update the issue sections.",
            })
            .pipe(Effect.asVoid),
  }
})

export { planSectionStep }
