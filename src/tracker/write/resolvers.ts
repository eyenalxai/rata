import { Array as Arr, Effect } from "effect"

import type { ResolvedContext } from "@/context/model"
import type { IssueId, LabelId, ProjectId } from "@/domain/id"
import type { IssueLabelVariables } from "@/linear/variables"
import type { ResolvedAssignee } from "@/tracker/assignee"
import type {
  IssueWriteFailure,
  IssueWriteDependencies,
  ResolvedLabel,
} from "@/tracker/write/model"

import { parseRefOrFail } from "@/domain/issue-ref"
import { AddLabelResponse, RemoveLabelResponse } from "@/linear/decode/issue"
import { mutationValue } from "@/linear/mutation"
import { resolveAssignee as resolveAssigneeValue } from "@/tracker/assignee"
import { toSummary } from "@/tracker/model"
import { resolveLabels as resolveLabelNames, resolveStateName } from "@/tracker/resolve"
import { addLabelMutation, removeLabelMutation } from "@/tracker/write/documents"
import { makeRelationResolvers } from "@/tracker/write/relations"

const makeIssueWriteResolvers = ({
  client,
  mutations,
  contexts,
  gateway,
  projects,
}: IssueWriteDependencies) => {
  const resolveIssueId = Effect.fn("IssueWriter.resolveIssueId")(function* resolveIssueId(
    input: string,
  ) {
    const ref = yield* parseRefOrFail(input)
    return yield* gateway.issue.id(ref)
  })

  const issueTeamContext = Effect.fn("IssueWriter.issueTeamContext")(
    function* resolveIssueTeamContext(context: ResolvedContext, issueId: IssueId) {
      const teamId = yield* gateway.issue.teamId(issueId)
      if (context.team?.identity.id === teamId) {
        return context
      }
      return yield* contexts.resolve({ teamId, viewer: false })
    },
  )

  const addLabel = Effect.fn("IssueWriter.addLabel")(function* addLabel(
    issueId: IssueId,
    labelId: LabelId,
  ) {
    return yield* mutations
      .run({
        document: addLabelMutation,
        variables: { id: issueId, labelId } satisfies IssueLabelVariables,
        response: AddLabelResponse,
        select: (data) => mutationValue(data.issueAddLabel.success, data.issueAddLabel.issue),
        message: "Linear did not add the label.",
      })
      .pipe(Effect.map(toSummary))
  })

  const removeLabel = Effect.fn("IssueWriter.removeLabel")(function* removeLabel(
    issueId: IssueId,
    labelId: LabelId,
  ) {
    return yield* mutations
      .run({
        document: removeLabelMutation,
        variables: { id: issueId, labelId } satisfies IssueLabelVariables,
        response: RemoveLabelResponse,
        select: (data) => mutationValue(data.issueRemoveLabel.success, data.issueRemoveLabel.issue),
        message: "Linear did not remove the label.",
      })
      .pipe(Effect.map(toSummary))
  })

  const resolveAssignee = Effect.fn("IssueWriter.resolveAssignee")(function* resolveAssignee(
    context: ResolvedContext,
    value: string,
  ): Effect.fn.Return<ResolvedAssignee, IssueWriteFailure> {
    return yield* resolveAssigneeValue(gateway, contexts.viewer(context), value)
  })

  const resolveProjectId = Effect.fn("IssueWriter.resolveProjectId")(function* resolveProjectId(
    value: string,
  ): Effect.fn.Return<ProjectId, IssueWriteFailure> {
    return yield* projects.resolveId(value)
  })

  const issueStateIdByName = Effect.fn("IssueWriter.issueStateIdByName")(
    function* issueStateIdByName(context: ResolvedContext, issueId: IssueId, name: string) {
      const target = yield* issueTeamContext(context, issueId)
      const state = yield* resolveStateName(contexts, target, name)
      return state.id
    },
  )

  const resolveLabels = Effect.fn("IssueWriter.resolveLabels")(function* resolveLabels(
    context: ResolvedContext,
    names: readonly string[],
  ): Effect.fn.Return<readonly ResolvedLabel[], IssueWriteFailure> {
    const resolved = yield* resolveLabelNames(contexts, context, names)
    return Arr.map(resolved, (label) => ({ id: label.id, name: label.name }))
  })

  const resolveIssueLabels = Effect.fn("IssueWriter.resolveIssueLabels")(
    function* resolveIssueLabels(
      context: ResolvedContext,
      issueId: IssueId,
      names: readonly string[],
    ): Effect.fn.Return<readonly ResolvedLabel[], IssueWriteFailure> {
      const target = yield* issueTeamContext(context, issueId)
      const resolved = yield* resolveLabelNames(contexts, target, names)
      return Arr.map(resolved, (label) => ({ id: label.id, name: label.name }))
    },
  )

  return {
    ...makeRelationResolvers({ client }),
    addLabel,
    issueStateIdByName,
    removeLabel,
    resolveAssignee,
    resolveIssueId,
    resolveIssueLabels,
    resolveLabels,
    resolveProjectId,
  }
}

export { makeIssueWriteResolvers }
