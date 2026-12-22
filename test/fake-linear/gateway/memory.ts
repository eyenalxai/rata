import type {
  MemoryIssue,
  MemoryLabel,
  MemoryProject,
  MemorySeed,
  MemoryTeam,
} from "@test/fake-linear/gateway/model"
import type { MemoryWriteState } from "@test/fake-linear/gateway/write"

import {
  byPriority,
  matchesIssue,
  relationConnections,
  summaryNode,
  toFullWorking,
  toWorking,
  withRelations,
} from "@test/fake-linear/gateway/issue"
import { defaultPriorities } from "@test/fake-linear/gateway/model"
import {
  attachPullRequest,
  changeLabel,
  createComment,
  createIssues,
  createRelation,
  deleteRelation,
  updateIssue,
} from "@test/fake-linear/gateway/write"
import { decodeVariables } from "@test/fake-linear/model"
import { Array as Arr, Effect, Option, Order, Redacted, Schema, String as Str } from "effect"

import type { JsonObject } from "@/domain/json"
import type { Connection } from "@/linear/connection"
import type { TeamDetail } from "@/linear/decode/team"
import type { LinearGatewayShape } from "@/linear/gateway"
import type { GraphQLVariables } from "@/linear/schema"

import { isUuid } from "@/domain/id"
import { LinearAuthError, LinearGraphQLError } from "@/linear/errors"
import {
  CommentByIdVariables,
  IssueRefsVariables,
  IssueRefVariables,
  IssueRelationsVariables,
  IssueRelationsWithInverseVariables,
} from "@/linear/variables"

const paginate = <A extends { readonly id: string }>(
  nodes: readonly A[],
  options: {
    readonly after: string | null
    readonly limit: number
    readonly all?: boolean | undefined
  },
): Connection<A> => {
  const start =
    options.after === null
      ? 0
      : Option.getOrElse(
          Arr.findFirstIndex(nodes, (node) => node.id === options.after),
          () => -1,
        ) + 1
  if (options.all === true) {
    return { nodes: nodes.slice(start), pageInfo: { hasNextPage: false, endCursor: null } }
  }
  const page = nodes.slice(start, start + options.limit)
  return {
    nodes: page,
    pageInfo: {
      hasNextPage: start + page.length < nodes.length,
      endCursor: page.at(-1)?.id ?? null,
    },
  }
}

const byPriorityOrder = Order.make<MemoryIssue>((left, right) => {
  const comparison = byPriority(left.summary, right.summary)
  return comparison < 0 ? -1 : comparison > 0 ? 1 : 0
})

const labelView = (label: MemoryLabel) => ({
  id: label.id,
  name: label.name,
  color: label.color,
})

const projectVisible = (project: MemoryProject, teamId: string | undefined): boolean =>
  teamId === undefined ||
  project.teams === undefined ||
  Arr.some(project.teams, (team) => team === teamId)

const unsupported = (
  message = "The in-memory Linear gateway does not execute raw GraphQL documents.",
): LinearGraphQLError => new LinearGraphQLError({ code: "internal", message, details: [] })

const teamDetail = (team: MemoryTeam, labels: readonly MemoryLabel[]): TeamDetail => ({
  id: team.id,
  key: team.key,
  name: team.name,
  timezone: team.timezone,
  states: Arr.sort(
    team.states ?? [],
    Order.mapInput(Order.Number, (state: { readonly position: number }) => state.position),
  ),
  labels:
    team.labels ??
    Arr.map(
      Arr.filter(labels, (label) => label.teamId === team.id || label.teamId === null),
      (label) => ({
        id: label.id,
        name: label.name,
        color: label.color,
        scope: label.teamId === null ? ("workspace" as const) : ("team" as const),
      }),
    ),
  members: Arr.map(
    Arr.filter(team.members ?? [], (member) => member.active !== false),
    ({ active: _active, ...member }) => member,
  ),
  priorities: Arr.sort(
    team.priorities ?? defaultPriorities,
    Order.mapInput(Order.Number, (priority: { readonly priority: number }) => priority.priority),
  ),
})

const runWrite = (write: () => JsonObject) =>
  Effect.try({
    try: write,
    catch: (error) =>
      Schema.is(LinearGraphQLError)(error)
        ? error
        : new LinearGraphQLError({ code: "internal", message: String(error), details: [] }),
  })

const makeMemoryGateway = (seed: MemorySeed): LinearGatewayShape => {
  const issues = [...(seed.issues ?? [])]
  const teams = [...seed.teams]
  const labels = [...seed.labels]
  const projects = [...(seed.projects ?? [])]

  const findIssue = (ref: string): MemoryIssue | undefined =>
    Option.getOrUndefined(
      Arr.findFirst(
        issues,
        (issue) => String(issue.summary.id) === ref || issue.summary.identifier === ref,
      ),
    )

  const requireIssue = (ref: string): Effect.Effect<MemoryIssue, LinearGraphQLError> => {
    const issue = findIssue(ref)
    return issue === undefined
      ? Effect.fail(
          new LinearGraphQLError({
            code: "not_found",
            message: `No issue matches ${ref}.`,
            details: [],
          }),
        )
      : Effect.succeed(issue)
  }

  const writeState: MemoryWriteState = {
    viewer: seed.viewer,
    issues,
    teams,
    labels,
    projects,
    ...(seed.omitBatchTitles === undefined ? null : { omitBatchTitles: seed.omitBatchTitles }),
  }

  const pageInfo = { hasNextPage: false, endCursor: null }

  const issueOrThrow = (ref: string): MemoryIssue => {
    const issue = findIssue(ref)
    if (issue === undefined) {
      throw new LinearGraphQLError({
        code: "not_found",
        message: `No issue matches ${ref}.`,
        details: [],
      })
    }
    return issue
  }

  const queryCommentById = (variables: GraphQLVariables) => {
    const { filter } = decodeVariables(CommentByIdVariables, variables)
    const comment = Option.getOrUndefined(
      Arr.findFirst(
        Arr.flatMap(issues, (issue) => issue.comments ?? []),
        (candidate) => String(candidate.id) === String(filter.id.eq),
      ),
    )
    return {
      comments: { nodes: comment === undefined ? [] : [comment], pageInfo },
    }
  }

  const queryIssueRefs = (variables: GraphQLVariables) => {
    const { filter } = decodeVariables(IssueRefsVariables, variables)
    const refs = new Set(Arr.map(filter?.id?.in ?? [], String))
    const nodes = Arr.map(
      Arr.filter(
        issues,
        (issue) => refs.has(String(issue.summary.id)) || refs.has(issue.summary.identifier),
      ),
      (issue) => ({ id: issue.summary.id, identifier: issue.summary.identifier }),
    )
    return { issues: { nodes, pageInfo } }
  }

  const queryIssueBody = (variables: GraphQLVariables) => {
    const { id } = decodeVariables(IssueRefVariables, variables)
    const issue = issueOrThrow(id)
    return {
      issue: {
        id: issue.summary.id,
        identifier: issue.summary.identifier,
        description: issue.description,
        updatedAt: issue.summary.updatedAt,
      },
    }
  }

  const execute = ((query: string, variables: GraphQLVariables) => {
    const failure = Option.getOrUndefined(
      Arr.findFirst(seed.failOn ?? [], (fragment) => Str.includes(fragment)(query)),
    )
    if (failure !== undefined) {
      return Effect.fail(
        new LinearGraphQLError({
          code: "internal",
          message: `The in-memory Linear gateway was told to fail ${failure}.`,
          details: [],
        }),
      )
    }
    if (Str.includes("query IssueRelationsWithInverse")(query)) {
      const { id } = decodeVariables(IssueRelationsWithInverseVariables, variables)
      const issue = findIssue(String(id))
      return Effect.succeed(
        issue === undefined
          ? {
              issue: {
                relations: { nodes: [], pageInfo },
                inverseRelations: { nodes: [], pageInfo },
              },
            }
          : { issue: relationConnections(issue) },
      )
    }
    if (Str.includes("query IssueRelations")(query)) {
      const { id } = decodeVariables(IssueRelationsVariables, variables)
      const issue = findIssue(String(id))
      return Effect.succeed({
        issue: {
          relations:
            issue === undefined ? { nodes: [], pageInfo } : relationConnections(issue).relations,
        },
      })
    }
    if (Str.includes("query IssueInverseRelations")(query)) {
      const { id } = decodeVariables(IssueRelationsVariables, variables)
      const issue = findIssue(String(id))
      return Effect.succeed({
        issue: {
          inverseRelations:
            issue === undefined
              ? { nodes: [], pageInfo }
              : relationConnections(issue).inverseRelations,
        },
      })
    }
    if (Str.includes("query IssueRefs")(query)) {
      return Effect.succeed(queryIssueRefs(variables))
    }
    if (Str.includes("query CommentById")(query)) {
      return Effect.succeed(queryCommentById(variables))
    }
    if (Str.includes("query IssueBody")(query)) {
      return runWrite(() => queryIssueBody(variables))
    }
    if (Str.includes("mutation IssueBatchCreate")(query)) {
      return runWrite(() => createIssues(writeState, variables))
    }
    if (Str.includes("mutation UpdateIssue")(query)) {
      return runWrite(() => updateIssue(writeState, variables))
    }
    if (Str.includes("mutation AddLabel")(query)) {
      return runWrite(() => changeLabel(writeState, variables, "add"))
    }
    if (Str.includes("mutation RemoveLabel")(query)) {
      return runWrite(() => changeLabel(writeState, variables, "remove"))
    }
    if (Str.includes("mutation CreateComment")(query)) {
      return runWrite(() => createComment(writeState, variables))
    }
    if (Str.includes("mutation IssueRelationCreate")(query)) {
      return runWrite(() => createRelation(writeState, variables))
    }
    if (Str.includes("mutation IssueRelationDelete")(query)) {
      return runWrite(() => deleteRelation(writeState, variables))
    }
    if (Str.includes("mutation AttachGitHubPr")(query)) {
      return runWrite(() => attachPullRequest(writeState, variables))
    }
    return Effect.fail(
      unsupported(`The in-memory Linear gateway does not execute ${Str.slice(0, 60)(query)}.`),
    )
  }) as LinearGatewayShape["client"]["execute"]
  const executeWithKey = (() =>
    Effect.fail(unsupported())) as LinearGatewayShape["client"]["executeWithKey"]
  const executeMutationAttempt = execute
  const viewer = Effect.succeed(seed.viewer)
  const rejectedKeys = new Set<string>(seed.rejectedKeys)

  const workspaceFor = (apiKey: Redacted.Redacted) => seed.workspaces?.[Redacted.value(apiKey)]

  const viewerWithKey = (apiKey: Redacted.Redacted) => {
    const workspace = workspaceFor(apiKey)
    return rejectedKeys.has(Redacted.value(apiKey))
      ? Effect.fail(
          new LinearAuthError({
            code: "auth",
            message: "Linear rejected the API key.",
            status: 401,
          }),
        )
      : Effect.succeed(workspace?.viewer ?? seed.viewer)
  }

  const client: LinearGatewayShape["client"] = {
    execute,
    executeMutationAttempt,
    executeWithKey,
    viewer,
    viewerWithKey,
    withKey: () => client,
  }

  const gateway: LinearGatewayShape = {
    client,
    viewer,
    viewerWithKey,
    issue: {
      id: (ref) => requireIssue(String(ref)).pipe(Effect.map((issue) => issue.summary.id)),
      summary: (ref) => requireIssue(String(ref)).pipe(Effect.map((issue) => issue.summary)),
      labels: (ref) =>
        requireIssue(String(ref)).pipe(Effect.map((issue) => issue.summary.labels.nodes)),
      teamId: (issueId) => requireIssue(String(issueId)).pipe(Effect.map((issue) => issue.team.id)),
      list: (options) => {
        const matching = Arr.filter(issues, (issue) => matchesIssue(issue, options))
        const sorted = options.sort === "priority" ? Arr.sort(matching, byPriorityOrder) : matching
        return Effect.succeed(
          paginate(
            Arr.map(sorted, (issue) => withRelations(issue, options.include)),
            options,
          ),
        )
      },
      search: (term, options) => {
        const text = Str.toLowerCase(term)
        const matching = Arr.filter(
          issues,
          (issue) =>
            issue.team.id === options.teamId &&
            (Str.includes(text)(Str.toLowerCase(issue.summary.title)) ||
              Str.includes(text)(Str.toLowerCase(issue.description ?? ""))),
        )
        return Effect.succeed(
          paginate(
            Arr.map(matching, (issue) => issue.summary),
            options,
          ),
        )
      },
      workingSet: (refs, options) => {
        const requested = new Set(Arr.map(refs, String))
        const matching = Arr.filter(
          issues,
          (issue) =>
            requested.has(String(issue.summary.id)) || requested.has(issue.summary.identifier),
        )
        const workingPageInfo = { hasNextPage: false, endCursor: null }
        return Effect.succeed(
          options.mode === "summary"
            ? {
                mode: "summary" as const,
                nodes: Arr.map(matching, summaryNode),
                pageInfo: workingPageInfo,
              }
            : options.mode === "full"
              ? {
                  mode: "full" as const,
                  nodes: Arr.map(matching, (issue) => toFullWorking(issue, issues, options)),
                  pageInfo: workingPageInfo,
                }
              : {
                  mode: "working" as const,
                  nodes: Arr.map(matching, (issue) => toWorking(issue, issues, options)),
                  pageInfo: workingPageInfo,
                },
        )
      },
    },
    team: {
      list: (options) => Effect.succeed(paginate(teams, options)),
      byKey: (ref) =>
        Effect.succeed(
          Option.getOrUndefined(
            Arr.findFirst(teams, (team) => (isUuid(ref) ? team.id === ref : team.key === ref)),
          ),
        ),
      byName: (name) =>
        Effect.succeed(
          Option.getOrUndefined(
            Arr.findFirst(teams, (team) => Str.toLowerCase(team.name) === Str.toLowerCase(name)),
          ),
        ),
      byId: (id) =>
        Effect.succeed(Option.getOrUndefined(Arr.findFirst(teams, (team) => team.id === id))),
      details: (team) => {
        const found = Option.getOrUndefined(
          Arr.findFirst(teams, (candidate) => candidate.id === team.id),
        )
        return found === undefined
          ? Effect.fail(
              new LinearGraphQLError({
                code: "not_found",
                message: `No team with id ${team.id}.`,
                details: [],
              }),
            )
          : Effect.succeed(teamDetail(found, labels))
      },
    },
    label: {
      list: (teamId, options) =>
        Effect.succeed(
          paginate(
            Arr.map(
              Arr.filter(labels, (label) => label.teamId === teamId),
              labelView,
            ),
            options,
          ),
        ),
      listAvailable: (teamId, options) =>
        Effect.succeed(
          paginate(
            Arr.map(
              Arr.filter(labels, (label) => label.teamId === teamId || label.teamId === null),
              labelView,
            ),
            options,
          ),
        ),
    },
    project: {
      list: (options) =>
        Effect.succeed(
          paginate(
            Arr.filter(
              projects,
              (project) =>
                (options.includeArchived === true || !project.trashed) &&
                projectVisible(project, options.teamId),
            ),
            options,
          ),
        ),
      byId: (id) =>
        Effect.succeed(
          Option.getOrUndefined(Arr.findFirst(projects, (project) => project.id === id)),
        ),
    },
    user: {
      byId: (id) => {
        const known =
          id === seed.viewer.id ||
          Arr.some(issues, (issue) => issue.summary.assignee?.id === id) ||
          Arr.some(teams, (team) => Arr.some(team.members ?? [], (member) => member.id === id))
        return Effect.succeed(known ? id : undefined)
      },
    },
    withKey: (apiKey) => {
      const workspace = workspaceFor(apiKey)
      if (workspace === undefined) {
        return gateway
      }
      return makeMemoryGateway({
        viewer: workspace.viewer ?? seed.viewer,
        teams: workspace.teams ?? seed.teams,
        labels: workspace.labels ?? seed.labels,
        ...((workspace.projects ?? seed.projects) === undefined
          ? null
          : { projects: workspace.projects ?? seed.projects ?? [] }),
        ...((workspace.issues ?? seed.issues) === undefined
          ? null
          : { issues: workspace.issues ?? seed.issues ?? [] }),
        ...(seed.rejectedKeys === undefined ? null : { rejectedKeys: seed.rejectedKeys }),
      })
    },
  }
  return gateway
}

export { makeMemoryGateway }
