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
  decodeVariables,
  defaultPriorities,
  defaultViewer,
  jsonResponse,
  paginate,
  readRequest,
} from "@test/fake-linear/model"
import { handleMutation } from "@test/fake-linear/mutation"
import { handleProjectQuery } from "@test/fake-linear/project"
import { Array as Arr, Option, Record as Rec, String as Str } from "effect"

import {
  LabelListVariables,
  TeamByIdVariables,
  TeamByKeyVariables,
  TeamByNameVariables,
  TeamLabelsVariables,
  TeamMembersVariables,
  TeamStatesVariables,
  TeamsVariables,
  UserByIdVariables,
} from "@/linear/variables"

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
    const variables = decodeVariables(TeamByIdVariables, graphql.variables)
    return jsonResponse({
      data: {
        teams: paginate(
          Arr.filter(state.teams, (item) => item.id === variables.id),
          variables,
        ),
      },
    })
  }
  if (Str.includes("query TeamByKey")(query)) {
    const variables = decodeVariables(TeamByKeyVariables, graphql.variables)
    return jsonResponse({
      data: {
        teams: paginate(
          Arr.filter(state.teams, (item) => item.key === variables.key),
          variables,
        ),
      },
    })
  }
  if (Str.includes("query TeamByName")(query)) {
    const variables = decodeVariables(TeamByNameVariables, graphql.variables)
    return jsonResponse({
      data: {
        teams: paginate(
          Arr.filter(
            state.teams,
            (item) => Str.toLowerCase(item.name) === Str.toLowerCase(variables.name),
          ),
          variables,
        ),
      },
    })
  }
  if (Str.includes("query Teams")(query)) {
    const variables = decodeVariables(TeamsVariables, graphql.variables)
    return jsonResponse({ data: { teams: paginate(state.teams, variables) } })
  }
  if (Str.includes("query TeamStates")(query)) {
    const variables = decodeVariables(TeamStatesVariables, graphql.variables)
    const team = Option.getOrUndefined(
      Arr.findFirst(state.teams, (item) => item.id === variables.teamId),
    )
    return jsonResponse({
      data: { team: { states: paginate(team?.states ?? [], variables) } },
    })
  }
  if (Str.includes("query TeamMembers")(query)) {
    const variables = decodeVariables(TeamMembersVariables, graphql.variables)
    const team = Option.getOrUndefined(
      Arr.findFirst(state.teams, (item) => item.id === variables.teamId),
    )
    return jsonResponse({
      data: { team: { members: paginate(team?.members ?? [], variables) } },
    })
  }
  if (Str.includes("query TeamLabels")(query)) {
    const variables = decodeVariables(TeamLabelsVariables, graphql.variables)
    const labels = Arr.map(
      Arr.filter(
        state.labels,
        (label) => label.teamId === variables.teamId || label.teamId === null,
      ),
      (label) => ({
        id: label.id,
        name: label.name,
        color: label.color,
        team: label.teamId === null ? null : { id: label.teamId },
      }),
    )
    return jsonResponse({ data: { issueLabels: paginate(labels, variables) } })
  }
  if (Str.includes("query IssuePriorityValues")(query)) {
    return jsonResponse({ data: { issuePriorityValues: state.priorities } })
  }
  if (Str.includes("query UserById")(query)) {
    const variables = decodeVariables(UserByIdVariables, graphql.variables)
    const users = variables.id === defaultViewer.id ? [{ id: defaultViewer.id }] : []
    return jsonResponse({ data: { users: { nodes: users } } })
  }
  if (Str.includes("query AvailableLabels")(query)) {
    const variables = decodeVariables(LabelListVariables, graphql.variables)
    const available = Arr.map(
      Arr.filter(
        state.labels,
        (label) => label.teamId === variables.teamId || label.teamId === null,
      ),
      ({ id, name, color }) => ({ id, name, color }),
    )
    return jsonResponse({ data: { issueLabels: paginate(available, variables) } })
  }
  if (Str.includes("query Labels")(query)) {
    const variables = decodeVariables(LabelListVariables, graphql.variables)
    const teamLabels = Arr.map(
      Arr.filter(state.labels, (label) => label.teamId === variables.teamId),
      ({ id, name, color }) => ({ id, name, color }),
    )
    return jsonResponse({ data: { issueLabels: paginate(teamLabels, variables) } })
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
