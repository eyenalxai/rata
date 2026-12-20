import type {
  FakeLabel,
  FakePriority,
  FakeProject,
  FakeTeam,
  FakeViewer,
  FakeWorkspace,
  GraphQLRequest,
  Handler,
} from "@test/fake-linear/model"
import type { FakeState } from "@test/fake-linear/mutation"

import {
  defaultPriorities,
  defaultViewer,
  jsonResponse,
  paginate,
  readRequest,
} from "@test/fake-linear/model"
import { handleMutation } from "@test/fake-linear/mutation"
import { handleProjectQuery } from "@test/fake-linear/project"
import { Array as Arr, Option, Record as Rec, String as Str } from "effect"

const handleQuery = (
  graphql: GraphQLRequest,
  state: FakeState,
  viewer: FakeViewer,
): Response | undefined => {
  const query = graphql.query
  if (Str.includes("query Viewer")(query)) {
    return jsonResponse({ data: { viewer } })
  }
  if (Str.includes("query TeamById")(query)) {
    const id = graphql.variables.id
    return jsonResponse({
      data: {
        teams: paginate(
          Arr.filter(state.teams, (item) => item.id === id),
          graphql.variables,
        ),
      },
    })
  }
  if (Str.includes("query TeamByKey")(query)) {
    const key = graphql.variables.key
    return jsonResponse({
      data: {
        teams: paginate(
          Arr.filter(state.teams, (item) => item.key === key),
          graphql.variables,
        ),
      },
    })
  }
  if (Str.includes("query TeamByName")(query)) {
    const name = graphql.variables.name
    return jsonResponse({
      data: {
        teams: paginate(
          Arr.filter(
            state.teams,
            (item) =>
              typeof name === "string" && Str.toLowerCase(item.name) === Str.toLowerCase(name),
          ),
          graphql.variables,
        ),
      },
    })
  }
  if (Str.includes("query Teams")(query)) {
    return jsonResponse({ data: { teams: paginate(state.teams, graphql.variables) } })
  }
  if (Str.includes("query TeamStates")(query)) {
    const team = Option.getOrUndefined(
      Arr.findFirst(state.teams, (item) => item.id === graphql.variables.teamId),
    )
    return jsonResponse({
      data: { team: { states: paginate(team?.states ?? [], graphql.variables) } },
    })
  }
  if (Str.includes("query TeamMembers")(query)) {
    const team = Option.getOrUndefined(
      Arr.findFirst(state.teams, (item) => item.id === graphql.variables.teamId),
    )
    return jsonResponse({
      data: { team: { members: paginate(team?.members ?? [], graphql.variables) } },
    })
  }
  if (Str.includes("query TeamLabels")(query)) {
    const teamId = graphql.variables.teamId
    const labels = Arr.map(
      Arr.filter(state.labels, (label) => label.teamId === teamId || label.teamId === null),
      (label) => ({
        id: label.id,
        name: label.name,
        color: label.color,
        team: label.teamId === null ? null : { id: label.teamId },
      }),
    )
    return jsonResponse({ data: { issueLabels: paginate(labels, graphql.variables) } })
  }
  if (Str.includes("query IssuePriorityValues")(query)) {
    return jsonResponse({ data: { issuePriorityValues: state.priorities } })
  }
  if (Str.includes("query UserById")(query)) {
    const id = graphql.variables.id
    const users = id === defaultViewer.id ? [{ id: defaultViewer.id }] : []
    return jsonResponse({ data: { users: { nodes: users } } })
  }
  if (Str.includes("query AvailableLabels")(query)) {
    const teamId = graphql.variables.teamId
    const available = Arr.map(
      Arr.filter(state.labels, (label) => label.teamId === teamId || label.teamId === null),
      ({ id, name, color }) => ({ id, name, color }),
    )
    return jsonResponse({ data: { issueLabels: paginate(available, graphql.variables) } })
  }
  if (Str.includes("query Labels")(query)) {
    const teamId = graphql.variables.teamId
    const teamLabels = Arr.map(
      Arr.filter(state.labels, (label) => label.teamId === teamId),
      ({ id, name, color }) => ({ id, name, color }),
    )
    return jsonResponse({ data: { issueLabels: paginate(teamLabels, graphql.variables) } })
  }
  return handleProjectQuery(graphql, state.projects)
}

const makeFakeLinear = (seed: {
  readonly teams: readonly FakeTeam[]
  readonly labels: readonly FakeLabel[]
  readonly projects?: readonly FakeProject[]
  readonly priorities?: readonly FakePriority[]
  readonly workspaces?: Readonly<Record<string, FakeWorkspace>>
  readonly rejectedKeys?: readonly string[]
}) => {
  const labels = [...seed.labels]
  const teams = [...seed.teams]
  const projects = [...(seed.projects ?? [])]
  const priorities = [...(seed.priorities ?? defaultPriorities)]
  const workspaces = new Map(
    Arr.map(
      Rec.toEntries(seed.workspaces ?? {}),
      ([apiKey, workspace]): readonly [
        string,
        {
          readonly viewer: FakeViewer
          readonly teams: FakeTeam[]
          readonly labels: FakeLabel[]
          readonly priorities: FakePriority[]
        },
      ] => [
        apiKey,
        {
          viewer: workspace.viewer,
          teams: [...workspace.teams],
          labels: [...(workspace.labels ?? [])],
          priorities: [...(workspace.priorities ?? priorities)],
        },
      ],
    ),
  )
  const rejectedKeys = new Set(seed.rejectedKeys)
  const requests: GraphQLRequest[] = []
  const handler: Handler = (request) => {
    const graphql = readRequest(request)
    const apiKey = request.headers.authorization
    if (apiKey !== undefined && rejectedKeys.has(apiKey)) {
      return jsonResponse({ errors: [{ message: "Authentication required" }] }, 401)
    }
    requests.push(apiKey === undefined ? graphql : { ...graphql, authorization: apiKey })
    const scoped = apiKey === undefined ? undefined : workspaces.get(apiKey)
    const state: FakeState = {
      teams: scoped?.teams ?? teams,
      labels: scoped?.labels ?? labels,
      projects,
      priorities: scoped?.priorities ?? priorities,
    }
    return (
      handleMutation(graphql, state) ??
      handleQuery(graphql, state, scoped?.viewer ?? defaultViewer) ??
      jsonResponse({ errors: [{ message: `Unexpected query: ${graphql.query}` }] }, 400)
    )
  }
  return { handler, requests }
}

export { makeFakeLinear }
