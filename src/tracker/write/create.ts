import { Array as Arr, Effect } from "effect"

import type { ResolvedContext } from "@/context/model"
import type { IssueId, ProjectId, TeamId, UserId, WorkflowStateId } from "@/domain/id"
import type { IssueDefaults } from "@/domain/issue-defaults"
import type { Priority } from "@/domain/priority"
import type { IssueCreateInput } from "@/linear/input"
import type { CreateIssueVariables } from "@/linear/variables"
import type { ResolvedLabel } from "@/tracker/write/model"
import type { IssueCreateStack } from "@/tracker/write/stack"
import type { IssueCreateOptions } from "@/tracker/write/write-types"

import { priorityValue } from "@/domain/priority"
import { CreateIssueResponse } from "@/linear/decode/issue"
import { mutationValue } from "@/linear/mutation"
import { toSummary } from "@/tracker/model"
import { requireTeamId, resolveStateName } from "@/tracker/resolve"
import { createIssueMutation } from "@/tracker/write/documents"

type CreateDependencies = IssueCreateStack

const labelsFor = (options: IssueCreateOptions, defaults: IssueDefaults): readonly string[] => [
  ...defaults.labels,
  ...(options.labels ?? []),
]

const priorityFor = (options: IssueCreateOptions, defaults: IssueDefaults): Priority | null => {
  const priority = options.priority ?? defaults.priority
  return priority === "none" ? null : priority
}

const dedupeLabels = (labels: readonly ResolvedLabel[]): readonly ResolvedLabel[] => {
  const seen = new Set<string>()
  const unique: ResolvedLabel[] = []
  for (const label of labels) {
    if (!seen.has(label.id)) {
      seen.add(label.id)
      unique.push(label)
    }
  }
  return unique
}

type CreateInputFields = {
  readonly teamId: TeamId
  readonly title: string
  readonly body: string | undefined
  readonly labels: readonly ResolvedLabel[]
  readonly stateId: WorkflowStateId | undefined
  readonly parentId: IssueId | undefined
  readonly projectId: ProjectId | undefined
  readonly assigneeId: UserId | null
  readonly priority: Priority | null
}

const createInputOf = (fields: CreateInputFields): IssueCreateInput => ({
  teamId: fields.teamId,
  title: fields.title,
  ...(fields.body !== undefined && fields.body.length > 0 ? { description: fields.body } : null),
  ...(fields.labels.length === 0
    ? null
    : { labelIds: Arr.map(fields.labels, (label) => label.id) }),
  ...(fields.stateId === undefined ? null : { stateId: fields.stateId }),
  ...(fields.parentId === undefined ? null : { parentId: fields.parentId }),
  ...(fields.projectId === undefined ? null : { projectId: fields.projectId }),
  ...(fields.assigneeId === null ? null : { assigneeId: fields.assigneeId }),
  ...(fields.priority === null ? null : { priority: priorityValue(fields.priority) }),
})

const makeCreateWrites = ({ mutations, contexts, resolvers }: CreateDependencies) => {
  const resolve = Effect.fn("IssueWriter.resolveCreate")(function* resolveCreate(
    context: ResolvedContext,
    options: IssueCreateOptions,
  ) {
    const teamId = yield* requireTeamId(context)
    const assigneeInput = options.assignee ?? context.defaults.assignee ?? undefined
    const resolvedAssignee =
      assigneeInput === undefined ? null : yield* resolvers.resolveAssignee(context, assigneeInput)
    const assignee = resolvedAssignee === null ? null : resolvedAssignee.value
    const names = labelsFor(options, context.defaults)
    const resolved = names.length === 0 ? [] : yield* resolvers.resolveLabels(context, names)
    const labels = dedupeLabels(resolved)

    const stateId =
      options.state === undefined
        ? undefined
        : (yield* resolveStateName(contexts, context, options.state)).id
    const parentId =
      options.parent === undefined ? undefined : yield* resolvers.resolveIssueId(options.parent)
    const project = options.project ?? context.project
    const projectId = project === null ? undefined : yield* resolvers.resolveProjectId(project)
    const priority = priorityFor(options, context.defaults)
    const input = createInputOf({
      teamId,
      title: options.title,
      body: options.body,
      labels,
      stateId,
      parentId,
      projectId,
      assigneeId: resolvedAssignee === null ? null : resolvedAssignee.id,
      priority,
    })

    return {
      input,
      plan: {
        team: options.team ?? context.storedTeam ?? teamId,
        title: options.title,
        labels: Arr.map(labels, (label) => label.name),
        assignee,
        priority,
      },
    }
  })

  const create = Effect.fn("IssueWriter.create")(function* create(
    context: ResolvedContext,
    options: IssueCreateOptions,
  ) {
    const { input } = yield* resolve(context, options)
    const issue = yield* mutations
      .run({
        document: createIssueMutation,
        variables: { input } satisfies CreateIssueVariables,
        response: CreateIssueResponse,
        select: (data) => mutationValue(data.issueCreate.success, data.issueCreate.issue),
        message: "Linear did not create the issue.",
      })
      .pipe(Effect.map(toSummary))
    return { issue }
  })

  const planCreate = Effect.fn("IssueWriter.planCreate")(function* planCreate(
    context: ResolvedContext,
    options: IssueCreateOptions,
  ) {
    const resolved = yield* resolve(context, options)
    return resolved.plan
  })

  return { create, planCreate }
}

export { makeCreateWrites }
