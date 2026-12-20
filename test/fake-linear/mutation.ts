import type {
  FakeLabel,
  FakePriority,
  FakeProject,
  FakeTeam,
  GraphQLRequest,
} from "@test/fake-linear/model"

import { inputOf, jsonResponse, stringField } from "@test/fake-linear/model"
import { handleProjectMutation } from "@test/fake-linear/project"
import { Array as Arr, Option, String as Str } from "effect"

type FakeState = {
  readonly teams: FakeTeam[]
  readonly labels: FakeLabel[]
  readonly projects: FakeProject[]
  readonly priorities: readonly FakePriority[]
}

const handleMutation = (graphql: GraphQLRequest, state: FakeState): Response | undefined => {
  const query = graphql.query
  if (Str.includes("mutation TeamCreate")(query)) {
    const input = inputOf(graphql.variables)
    const name = stringField(input, "name")
    const key = typeof input.key === "string" ? input.key : undefined
    if (key !== undefined && Arr.some(state.teams, (team) => team.key === key)) {
      return jsonResponse({ errors: [{ message: `Duplicate team key: ${key}` }] })
    }
    const created = {
      id: `00000000-0000-0000-0000-${Str.padStart(12, "0")(String(state.teams.length + 1))}`,
      key: key ?? "AUTO",
      name,
      timezone: typeof input.timezone === "string" ? input.timezone : "America/Los_Angeles",
    }
    state.teams.push(created)
    return jsonResponse({ data: { teamCreate: { success: true, team: created } } })
  }
  if (Str.includes("mutation TeamUpdate")(query)) {
    const id = stringField(graphql.variables, "id")
    const timezone = stringField(inputOf(graphql.variables), "timezone")
    const index = Option.getOrElse(
      Arr.findFirstIndex(state.teams, (item) => item.id === id),
      () => -1,
    )
    const current = state.teams[index]
    if (current === undefined) {
      return jsonResponse({ data: { teamUpdate: { success: false, team: null } } })
    }
    const updated = { ...current, timezone }
    state.teams[index] = updated
    return jsonResponse({ data: { teamUpdate: { success: true, team: updated } } })
  }
  if (Str.includes("mutation CreateLabel")(query)) {
    const input = inputOf(graphql.variables)
    const name = stringField(input, "name")
    const created = {
      id: `label-${state.labels.length + 1}`,
      name,
      color: "#5E6AD2",
      teamId: stringField(input, "teamId"),
    }
    state.labels.push(created)
    return jsonResponse({
      data: {
        issueLabelCreate: {
          success: true,
          issueLabel: { id: created.id, name: created.name, color: created.color },
        },
      },
    })
  }
  if (Str.includes("mutation TeamDelete")(query)) {
    const id = stringField(graphql.variables, "id")
    const index = Option.getOrElse(
      Arr.findFirstIndex(state.teams, (item) => item.id === id),
      () => -1,
    )
    if (index === -1) {
      return jsonResponse({ data: { teamDelete: { success: false, entityId: id } } })
    }
    state.teams.splice(index, 1)
    return jsonResponse({ data: { teamDelete: { success: true, entityId: id } } })
  }
  return handleProjectMutation(graphql, state.projects)
}

export { type FakeState, handleMutation }
