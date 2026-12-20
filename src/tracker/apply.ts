import { Context, Effect, Layer, String as Str } from "effect"

import type { ResolvedContext } from "@/context/model"
import type { ApplyDocument } from "@/domain/apply"
import type { ApplyDependencies, ApplyPlanOptions } from "@/tracker/apply/model"
import type { IssueReadDocument, IssueWorkingSetFull } from "@/tracker/model"
import type { ApplyCommand, ApplyPlan, ApplyPlanError } from "@/tracker/plan"

import { TrackerError } from "@/domain/error"
import { planCommentStep } from "@/tracker/apply/comment"
import { planFieldStep } from "@/tracker/apply/fields"
import { planLabelSteps } from "@/tracker/apply/labels"
import { planPrStep } from "@/tracker/apply/pr"
import { planRelationSteps } from "@/tracker/apply/relations"
import { planSectionStep } from "@/tracker/apply/sections"
import { IssueReader } from "@/tracker/read"
import { IssueWriteStack } from "@/tracker/write/stack"

type IssueApplyShape = {
  readonly plan: (
    context: ResolvedContext,
    ref: string,
    document: ApplyDocument,
    options?: ApplyPlanOptions,
  ) => Effect.Effect<ApplyPlan, ApplyPlanError>
}

const isFullWorkingSet = (document: IssueReadDocument): document is IssueWorkingSetFull =>
  "description" in document && "relations" in document

const readApplySnapshot = Effect.fn("IssueApply.readSnapshot")(function* readSnapshot(
  reader: IssueReader["Service"],
  ref: string,
): Effect.fn.Return<IssueWorkingSetFull, ApplyPlanError> {
  const page = yield* reader.workingSet([ref], { comments: false, mode: "full" })
  const document = page.items[0]
  if (document === undefined || !isFullWorkingSet(document)) {
    return yield* Effect.die(`The full read of ${ref} returned no full working set.`)
  }
  return document
})

const validateComment = (document: ApplyDocument): Effect.Effect<void, ApplyPlanError> => {
  const comment = document.comment
  if (comment === undefined) {
    return Effect.void
  }
  const dedupeKey: unknown = comment.dedupeKey
  if (typeof dedupeKey !== "string" || Str.trim(dedupeKey).length === 0) {
    return Effect.fail(
      new TrackerError({
        code: "validation",
        message: "The comment needs a dedupeKey.",
        hint: "Set comment.dedupeKey to a stable string so a retry is safe.",
      }),
    )
  }
  return Effect.void
}

const makePlan = Effect.fn("IssueApply.makePlan")(function* planIssueDocument(
  command: ApplyCommand,
  dependencies: ApplyDependencies,
  context: ResolvedContext,
  ref: string,
  document: ApplyDocument,
  options: ApplyPlanOptions,
): Effect.fn.Return<ApplyPlan, ApplyPlanError> {
  yield* validateComment(document)
  const snapshot = options.snapshot ?? (yield* readApplySnapshot(dependencies.reader, ref))
  const pr =
    options.pr === undefined ? [] : [yield* planPrStep(dependencies, ref, snapshot, options.pr)]
  const fields = yield* planFieldStep(dependencies, context, ref, snapshot, document)
  const labels = yield* planLabelSteps(dependencies, context, ref, snapshot, document)
  const sections = yield* planSectionStep(dependencies, ref, snapshot, document)
  const comment = yield* planCommentStep(dependencies, ref, snapshot, document)
  const relations = yield* planRelationSteps(dependencies, ref, snapshot, document, options)
  return {
    action: command,
    identifier: snapshot.identifier,
    snapshot: snapshot.updatedAt,
    issue: snapshot,
    steps: [
      ...pr,
      ...(fields === null ? [] : [fields]),
      ...labels,
      ...(sections === null ? [] : [sections]),
      ...(comment === null ? [] : [comment]),
      ...relations,
    ],
  }
})

class IssueApply extends Context.Service<IssueApply, IssueApplyShape>()(
  "rata-cli/tracker/apply/IssueApply",
) {}

const layer = Layer.effect(
  IssueApply,
  Effect.gen(function* issueApplyLayer() {
    const stack = yield* IssueWriteStack
    const reader = yield* IssueReader
    const dependencies: ApplyDependencies = {
      comments: stack.comments,
      mutations: stack.mutations,
      reader,
      resolvers: stack.resolvers,
    }
    return IssueApply.of({
      plan: (context, ref, document, options = {}) =>
        makePlan(options.command ?? "apply", dependencies, context, ref, document, options),
    })
  }),
)

export { IssueApply, type IssueApplyShape, layer, readApplySnapshot }
