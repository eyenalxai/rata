/* oxlint-disable max-lines, typescript/no-unsafe-return, typescript/no-unsafe-call, typescript/no-unsafe-type-assertion -- the in-memory write adapter decodes unknown GraphQL input at the test seam. */
import type {
  MemoryIssue,
  MemoryLabel,
  MemoryProject,
  MemoryTeam,
} from "@test/fake-linear/gateway/model"

import { Array as Arr, Number as Num, Option, Schema, String as Str } from "effect"

import type { RelationType } from "@/domain/relation"
import type {
  IssueAttachment,
  IssueChild,
  IssueComment,
  IssueSummaryNode,
  IssueUser,
} from "@/linear/decode/issue"
import type { Viewer } from "@/linear/decode/viewer"

import { attachmentId, commentId, issueId, userId } from "@/domain/id"
import { isPriorityValue, priorityFromValue } from "@/domain/priority"
import { LinearGraphQLError } from "@/linear/errors"

const UpdateInput = Schema.Struct({
  title: Schema.optional(Schema.String),
  description: Schema.optional(Schema.NullOr(Schema.String)),
  stateId: Schema.optional(Schema.String),
  priority: Schema.optional(Schema.Finite),
  assigneeId: Schema.optional(Schema.NullOr(Schema.String)),
  projectId: Schema.optional(Schema.NullOr(Schema.String)),
  parentId: Schema.optional(Schema.NullOr(Schema.String)),
})
type UpdateInput = typeof UpdateInput.Type

const RelationInput = Schema.Struct({
  issueId: Schema.String,
  relatedIssueId: Schema.String,
  type: Schema.Literals(["blocks", "duplicate", "related", "similar"]),
})
type RelationInput = typeof RelationInput.Type

const CommentInput = Schema.Struct({
  issueId: Schema.String,
  body: Schema.String,
  id: Schema.optional(Schema.String),
})
type CommentInput = typeof CommentInput.Type

const CreateIssueInput = Schema.Struct({
  id: Schema.optional(Schema.String),
  teamId: Schema.String,
  title: Schema.optional(Schema.String),
  description: Schema.optional(Schema.NullOr(Schema.String)),
  parentId: Schema.optional(Schema.NullOr(Schema.String)),
  labelIds: Schema.optional(Schema.Array(Schema.String)),
  stateId: Schema.optional(Schema.NullOr(Schema.String)),
  assigneeId: Schema.optional(Schema.NullOr(Schema.String)),
  priority: Schema.optional(Schema.Finite),
})
type CreateIssueInput = typeof CreateIssueInput.Type

const BatchCreateInput = Schema.Struct({ issues: Schema.Array(CreateIssueInput) })
type BatchCreateInput = typeof BatchCreateInput.Type

type MemoryWriteState = {
  readonly viewer: Viewer
  readonly issues: MemoryIssue[]
  readonly teams: readonly MemoryTeam[]
  readonly labels: readonly MemoryLabel[]
  readonly projects: readonly MemoryProject[]
  readonly omitBatchTitles?: readonly string[] | undefined
}

const unsupported = (message: string) =>
  new LinearGraphQLError({ code: "internal", message, details: [] })

const decodeInput = <S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  value: unknown,
): S["Type"] | undefined => Option.getOrUndefined(Schema.decodeUnknownOption(schema)(value))

const childOf = (issue: MemoryIssue): IssueChild => ({
  id: issue.summary.id,
  identifier: issue.summary.identifier,
  title: issue.summary.title,
  state: issue.summary.state,
})

const requireIssue = (state: MemoryWriteState, id: string): MemoryIssue => {
  const issue = Option.getOrUndefined(
    Arr.findFirst(
      state.issues,
      (candidate) => String(candidate.summary.id) === id || candidate.summary.identifier === id,
    ),
  )
  if (issue === undefined) {
    throw unsupported(`No issue matches ${id}.`)
  }
  return issue
}

const replaceIssue = (state: MemoryWriteState, issue: MemoryIssue): void => {
  const index = Option.getOrElse(
    Arr.findFirstIndex(
      state.issues,
      (candidate) => String(candidate.summary.id) === String(issue.summary.id),
    ),
    () => -1,
  )
  if (index === -1) {
    throw unsupported(`No issue matches ${String(issue.summary.id)}.`)
  }
  state.issues[index] = issue
}

const userOf = (state: MemoryWriteState, id: string | null): IssueUser | null => {
  if (id === null) {
    return null
  }
  if (state.viewer.id === id) {
    return {
      id: userId(state.viewer.id),
      name: state.viewer.name,
      displayName: state.viewer.displayName,
    }
  }
  const member = Option.getOrUndefined(
    Arr.findFirst(
      Arr.flatMap(state.teams, (team) => team.members ?? []),
      (candidate) => candidate.id === id,
    ),
  )
  return member === undefined
    ? { id: userId(id), name: id, displayName: id }
    : { id: userId(member.id), name: member.name, displayName: member.displayName }
}

const updatedAt = () => "2026-01-07T00:00:00.000Z"

const updateIssue = (state: MemoryWriteState, variables: Record<string, unknown>) => {
  const input = decodeInput(UpdateInput, variables.input)
  if (input === undefined) {
    throw unsupported("The update input is not valid.")
  }
  const issue = requireIssue(state, String(variables.id))
  const team = Option.getOrUndefined(
    Arr.findFirst(state.teams, (candidate) => candidate.id === issue.team.id),
  )
  const stateNode =
    input.stateId === undefined
      ? undefined
      : Option.getOrUndefined(
          Arr.findFirst(team?.states ?? [], (candidate) => candidate.id === input.stateId),
        )
  if (input.stateId !== undefined && stateNode === undefined) {
    throw unsupported(`No workflow state matches ${input.stateId}.`)
  }
  const project =
    input.projectId === undefined
      ? undefined
      : input.projectId === null
        ? null
        : Option.getOrElse(
            Arr.findFirst(state.projects, (candidate) => candidate.id === input.projectId),
            () => {
              throw unsupported(`No project matches ${input.projectId}.`)
            },
          )
  const parent =
    input.parentId === undefined
      ? undefined
      : input.parentId === null
        ? null
        : (() => {
            const found = Option.getOrUndefined(
              Arr.findFirst(
                state.issues,
                (candidate) => String(candidate.summary.id) === input.parentId,
              ),
            )
            return found === undefined
              ? null
              : {
                  id: found.summary.id,
                  identifier: found.summary.identifier,
                  title: found.summary.title,
                }
          })()
  const priority =
    input.priority === undefined
      ? issue.summary.priority
      : isPriorityValue(input.priority)
        ? priorityFromValue(input.priority)
        : issue.summary.priority
  const updated: MemoryIssue = {
    ...issue,
    summary: {
      ...issue.summary,
      title: input.title ?? issue.summary.title,
      state:
        stateNode === undefined
          ? issue.summary.state
          : { name: stateNode.name, type: stateNode.type },
      priority,
      assignee:
        input.assigneeId === undefined ? issue.summary.assignee : userOf(state, input.assigneeId),
      project: project === undefined ? issue.summary.project : project,
      parent: parent === undefined ? issue.summary.parent : parent,
      updatedAt: updatedAt(),
    },
    description: input.description === undefined ? issue.description : input.description,
  }
  replaceIssue(state, updated)
  return { issueUpdate: { success: true, issue: updated.summary } }
}

const nextIdentifier = (team: MemoryTeam, issues: readonly MemoryIssue[]): string => {
  const prefix = `${team.key}-`
  const numbers = Arr.filter(
    Arr.map(
      Arr.filter(
        Arr.map(issues, (issue) => issue.summary.identifier),
        (identifier) => Str.startsWith(prefix)(identifier),
      ),
      (identifier) => Number(Str.slice(prefix.length)(identifier)),
    ),
    (value) => Number.isFinite(value),
  )
  const next = Option.match(Arr.head(numbers), {
    onNone: () => 1,
    onSome: (first) => Arr.max([first, ...Arr.drop(numbers, 1)], Num.Order) + 1,
  })
  return `${prefix}${next}`
}

const findWorkingIssue = (issues: readonly MemoryIssue[], ref: string): MemoryIssue | undefined =>
  Option.getOrUndefined(
    Arr.findFirst(
      issues,
      (issue) => String(issue.summary.id) === ref || issue.summary.identifier === ref,
    ),
  )

const resolveCreateState = (team: MemoryTeam, stateId: string | null | undefined) => {
  const explicit =
    stateId === undefined || stateId === null
      ? undefined
      : Option.getOrUndefined(
          Arr.findFirst(team.states ?? [], (candidate) => candidate.id === stateId),
        )
  if (stateId !== undefined && stateId !== null && explicit === undefined) {
    throw unsupported(`No workflow state matches ${stateId}.`)
  }
  const resolved =
    explicit ?? Arr.sortWith(team.states ?? [], (state) => state.position, Num.Order)[0]
  if (resolved === undefined) {
    throw unsupported(`Team ${team.key} has no workflow states.`)
  }
  return resolved
}

const resolveCreateLabels = (
  state: MemoryWriteState,
  team: MemoryTeam,
  labelIds: readonly string[] | undefined,
) =>
  Arr.map(labelIds ?? [], (labelId) => {
    const memoryLabel = Option.getOrUndefined(
      Arr.findFirst(state.labels, (candidate) => candidate.id === labelId),
    )
    const teamLabel = Option.getOrUndefined(
      Arr.findFirst(team.labels ?? [], (candidate) => candidate.id === labelId),
    )
    const label = memoryLabel ?? teamLabel
    if (label === undefined) {
      throw unsupported(`No label matches ${labelId}.`)
    }
    return { id: label.id, name: label.name }
  })

const createSummary = (
  state: MemoryWriteState,
  team: MemoryTeam,
  item: CreateIssueInput,
  working: readonly MemoryIssue[],
): { readonly issue: MemoryIssue; readonly parentId: string | null } => {
  const identifier = nextIdentifier(team, working)
  const id = issueId(item.id ?? `issue-${identifier}`)
  if (Arr.some(working, (issue) => String(issue.summary.id) === String(id))) {
    throw unsupported(`The issue id ${String(id)} already exists.`)
  }
  const resolvedState = resolveCreateState(team, item.stateId)
  const labels = resolveCreateLabels(state, team, item.labelIds)
  const parent =
    item.parentId === undefined || item.parentId === null
      ? undefined
      : findWorkingIssue(working, item.parentId)
  if (item.parentId !== undefined && item.parentId !== null && parent === undefined) {
    throw unsupported(`No issue matches ${item.parentId}.`)
  }
  const priority =
    item.priority !== undefined && isPriorityValue(item.priority)
      ? priorityFromValue(item.priority)
      : "none"
  const summary: IssueSummaryNode = {
    id,
    identifier,
    title: item.title ?? "Untitled",
    url: `https://linear.app/acme/issue/${identifier}/title`,
    state: { name: resolvedState.name, type: resolvedState.type },
    priority,
    createdAt: "2026-01-08T00:00:00.000Z",
    updatedAt: "2026-01-08T00:00:00.000Z",
    assignee:
      item.assigneeId === undefined || item.assigneeId === null
        ? null
        : userOf(state, item.assigneeId),
    project: null,
    parent:
      parent === undefined
        ? null
        : {
            id: parent.summary.id,
            identifier: parent.summary.identifier,
            title: parent.summary.title,
          },
    labels: { nodes: labels },
  }
  return {
    issue: {
      summary,
      description: item.description ?? null,
      team: { id: team.id, key: team.key, name: team.name },
    },
    parentId: item.parentId ?? null,
  }
}

const commitCreated = (
  state: MemoryWriteState,
  created: readonly { readonly issue: MemoryIssue; readonly parentId: string | null }[],
): void => {
  for (const item of created) {
    state.issues.push(item.issue)
  }
  for (const item of created) {
    if (item.parentId === null) {
      continue
    }
    const parent = findWorkingIssue(state.issues, item.parentId)
    if (parent === undefined) {
      continue
    }
    replaceIssue(state, {
      ...parent,
      children: [
        ...(parent.children ?? []),
        {
          id: item.issue.summary.id,
          identifier: item.issue.summary.identifier,
          title: item.issue.summary.title,
          state: item.issue.summary.state,
        },
      ],
    })
  }
}

const createIssues = (state: MemoryWriteState, variables: Record<string, unknown>) => {
  const input = decodeInput(BatchCreateInput, variables.input)
  if (input === undefined) {
    throw unsupported("The batch create input is not valid.")
  }
  const working = [...state.issues]
  const created: { readonly issue: MemoryIssue; readonly parentId: string | null }[] = []
  for (const item of input.issues) {
    if (Arr.some(state.omitBatchTitles ?? [], (title) => title === item.title)) {
      continue
    }
    const team = Option.getOrUndefined(
      Arr.findFirst(state.teams, (candidate) => candidate.id === item.teamId),
    )
    if (team === undefined) {
      throw unsupported(`No team matches ${item.teamId}.`)
    }
    const result = createSummary(state, team, item, working)
    working.push(result.issue)
    created.push(result)
  }
  commitCreated(state, created)
  return {
    issueBatchCreate: {
      success: true,
      issues: Arr.map(created, (item) => item.issue.summary),
    },
  }
}

const labelOf = (state: MemoryWriteState, issue: MemoryIssue, id: string) => {
  const label =
    Option.getOrUndefined(Arr.findFirst(state.labels, (candidate) => candidate.id === id)) ??
    Option.getOrUndefined(
      Arr.findFirst(issue.summary.labels.nodes, (candidate) => candidate.id === id),
    )
  if (label === undefined) {
    throw unsupported(`No label matches ${id}.`)
  }
  return { id: label.id, name: label.name }
}

const changeLabel = (
  state: MemoryWriteState,
  variables: Record<string, unknown>,
  mode: "add" | "remove",
) => {
  const issue = requireIssue(state, String(variables.id))
  const label = labelOf(state, issue, String(variables.labelId))
  const present = Arr.some(issue.summary.labels.nodes, (candidate) => candidate.id === label.id)
  const labels =
    mode === "add"
      ? present
        ? issue.summary.labels.nodes
        : [...issue.summary.labels.nodes, label]
      : Arr.filter(issue.summary.labels.nodes, (candidate) => candidate.id !== label.id)
  const updated: MemoryIssue = {
    ...issue,
    summary: { ...issue.summary, labels: { nodes: labels }, updatedAt: updatedAt() },
  }
  replaceIssue(state, updated)
  return {
    [mode === "add" ? "issueAddLabel" : "issueRemoveLabel"]: {
      success: true,
      issue: updated.summary,
    },
  }
}

const createComment = (state: MemoryWriteState, variables: Record<string, unknown>) => {
  const input = decodeInput(CommentInput, variables.input)
  if (input === undefined) {
    throw unsupported("The comment input is not valid.")
  }
  const issue = requireIssue(state, input.issueId)
  const existing = Option.getOrUndefined(
    Arr.findFirst(
      issue.comments ?? [],
      (comment) => input.id !== undefined && String(comment.id) === input.id,
    ),
  )
  if (existing !== undefined) {
    return { commentCreate: { success: false, comment: null } }
  }
  const comment: IssueComment = {
    id:
      input.id === undefined
        ? commentId(`comment-${(issue.comments ?? []).length + 1}`)
        : commentId(input.id),
    body: input.body,
    createdAt: "2026-01-06T00:00:00.000Z",
    user: {
      id: userId(state.viewer.id),
      name: state.viewer.name,
      displayName: state.viewer.displayName,
    },
  }
  const updated: MemoryIssue = {
    ...issue,
    comments: [...(issue.comments ?? []), comment],
  }
  replaceIssue(state, updated)
  return { commentCreate: { success: true, comment } }
}

const relationTypeOf = (value: string): RelationType =>
  value === "blocks" || value === "duplicate" || value === "related" ? value : "similar"

const createRelation = (state: MemoryWriteState, variables: Record<string, unknown>) => {
  const input = decodeInput(RelationInput, variables.input)
  if (input === undefined) {
    throw unsupported("The relation input is not valid.")
  }
  const source = requireIssue(state, input.issueId)
  const target = requireIssue(state, input.relatedIssueId)
  const type = relationTypeOf(input.type)
  const exists = Arr.some(
    source.relations ?? [],
    (relation) =>
      String(relation.relatedIssue.id) === String(target.summary.id) && relation.type === type,
  )
  if (exists) {
    return { issueRelationCreate: { success: true } }
  }
  replaceIssue(state, {
    ...source,
    relations: [...(source.relations ?? []), { type, relatedIssue: childOf(target) }],
  })
  replaceIssue(state, {
    ...target,
    inverseRelations: [...(target.inverseRelations ?? []), { type, issue: childOf(source) }],
  })
  return { issueRelationCreate: { success: true } }
}

const splitRelationId = (
  id: string,
):
  | { readonly inverse: boolean; readonly identifier: string; readonly index: number }
  | undefined => {
  const inverse = Str.startsWith("inverse-relation-")(id)
  const prefix = inverse ? "inverse-relation-" : "relation-"
  if (!Str.startsWith(prefix)(id)) {
    return undefined
  }
  const rest = Str.slice(prefix.length)(id)
  const separator = Option.getOrElse(Str.lastIndexOf("-")(rest), () => -1)
  if (separator === -1) {
    return undefined
  }
  const index = Math.trunc(Number(Str.slice(separator + 1)(rest)))
  if (!Number.isFinite(index)) {
    return undefined
  }
  return { inverse, identifier: Str.slice(0, separator)(rest), index }
}

const attachPullRequest = (state: MemoryWriteState, variables: Record<string, unknown>) => {
  const issue = requireIssue(state, String(variables.issueId))
  const url = String(variables.url)
  const existing = Option.getOrUndefined(
    Arr.findFirst(issue.attachments ?? [], (attachment) => attachment.url === url),
  )
  if (existing !== undefined) {
    return { attachmentLinkGitHubPR: { success: true, attachment: existing } }
  }
  const attachment: IssueAttachment = {
    id: attachmentId(
      `attachment-${issue.summary.identifier}-${(issue.attachments ?? []).length + 1}`,
    ),
    title: "Pull request",
    subtitle: null,
    url,
    sourceType: "github",
    createdAt: "2026-01-06T00:00:00.000Z",
    metadata: {},
  }
  replaceIssue(state, { ...issue, attachments: [...(issue.attachments ?? []), attachment] })
  return { attachmentLinkGitHubPR: { success: true, attachment } }
}

const deleteRelation = (state: MemoryWriteState, variables: Record<string, unknown>) => {
  const parsed = splitRelationId(String(variables.id))
  if (parsed === undefined) {
    throw unsupported(`No relation matches ${String(variables.id)}.`)
  }
  const issue = requireIssue(state, parsed.identifier)
  if (parsed.inverse) {
    const relation = (issue.inverseRelations ?? [])[parsed.index]
    if (relation === undefined) {
      throw unsupported(`No relation matches ${String(variables.id)}.`)
    }
    const other = Option.getOrUndefined(
      Arr.findFirst(
        state.issues,
        (candidate) => String(candidate.summary.id) === String(relation.issue.id),
      ),
    )
    if (other !== undefined) {
      replaceIssue(state, {
        ...other,
        relations: Arr.filter(
          other.relations ?? [],
          (candidate) =>
            String(candidate.relatedIssue.id) !== String(issue.summary.id) ||
            candidate.type !== relation.type,
        ),
      })
    }
    replaceIssue(state, {
      ...issue,
      inverseRelations: Arr.filter(issue.inverseRelations ?? [], (_, at) => at !== parsed.index),
    })
  } else {
    const relation = (issue.relations ?? [])[parsed.index]
    if (relation === undefined) {
      throw unsupported(`No relation matches ${String(variables.id)}.`)
    }
    const other = Option.getOrUndefined(
      Arr.findFirst(
        state.issues,
        (candidate) => String(candidate.summary.id) === String(relation.relatedIssue.id),
      ),
    )
    if (other !== undefined) {
      replaceIssue(state, {
        ...other,
        inverseRelations: Arr.filter(
          other.inverseRelations ?? [],
          (candidate) =>
            String(candidate.issue.id) !== String(issue.summary.id) ||
            candidate.type !== relation.type,
        ),
      })
    }
    replaceIssue(state, {
      ...issue,
      relations: Arr.filter(issue.relations ?? [], (_, at) => at !== parsed.index),
    })
  }
  return { issueRelationDelete: { success: true } }
}

export {
  attachPullRequest,
  changeLabel,
  createComment,
  createIssues,
  createRelation,
  deleteRelation,
  type MemoryWriteState,
  updateIssue,
}
