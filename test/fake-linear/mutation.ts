import type {
  FakeLabel,
  FakePriority,
  FakeProject,
  FakeTeam,
  GraphQLRequest,
} from "@test/fake-linear/model"

import { decodeVariables, jsonResponse } from "@test/fake-linear/model"
import { handleProjectMutation } from "@test/fake-linear/project"
import { Array as Arr, Option, String as Str } from "effect"

import {
  CreateLabelVariables,
  TeamCreateVariables,
  TeamDeleteVariables,
  TeamUpdateVariables,
} from "@/linear/variables"

type FakeState = {
  readonly teams: FakeTeam[]
  readonly labels: FakeLabel[]
  readonly projects: FakeProject[]
  readonly priorities: readonly FakePriority[]
}

const handleMutation = (graphql: GraphQLRequest, state: FakeState): Response | undefined => {
  const query = graphql.query
  if (Str.includes("mutation TeamCreate")(query)) {
    const { input } = decodeVariables(TeamCreateVariables, graphql.variables)
    if (input.key !== undefined && Arr.some(state.teams, (team) => team.key === input.key)) {
      return jsonResponse({ errors: [{ message: `Duplicate team key: ${input.key}` }] })
    }
    const created = {
      id: `00000000-0000-0000-0000-${Str.padStart(12, "0")(String(state.teams.length + 1))}`,
      key: input.key ?? "AUTO",
      name: input.name,
      timezone: input.timezone ?? "America/Los_Angeles",
    }
    state.teams.push(created)
    return jsonResponse({ data: { teamCreate: { success: true, team: created } } })
  }
  if (Str.includes("mutation TeamUpdate")(query)) {
    const { id, input } = decodeVariables(TeamUpdateVariables, graphql.variables)
    const index = Option.getOrElse(
      Arr.findFirstIndex(state.teams, (item) => item.id === id),
      () => -1,
    )
    const current = state.teams[index]
    if (current === undefined) {
      return jsonResponse({ data: { teamUpdate: { success: false, team: null } } })
    }
    const updated = { ...current, timezone: input.timezone }
    state.teams[index] = updated
    return jsonResponse({ data: { teamUpdate: { success: true, team: updated } } })
  }
  if (Str.includes("mutation CreateLabel")(query)) {
    const { input } = decodeVariables(CreateLabelVariables, graphql.variables)
    const created = {
      id: `label-${state.labels.length + 1}`,
      name: input.name,
      color: input.color ?? "#5E6AD2",
      teamId: input.teamId,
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
    const { id } = decodeVariables(TeamDeleteVariables, graphql.variables)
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
