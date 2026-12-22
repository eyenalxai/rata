import { Array as Arr, Effect, Order, Schema } from "effect"

import type { LinearClientShape } from "@/linear/client"
import type { Connection, PageOptions } from "@/linear/connection"
import type { Team, TeamDetail } from "@/linear/decode/team"
import type { LinearApiError } from "@/linear/errors"
import type {
  TeamByIdVariables,
  TeamByKeyVariables,
  TeamByNameVariables,
  TeamLabelsVariables,
  TeamMembersVariables,
  TeamStatesVariables,
  TeamsVariables,
} from "@/linear/variables"

import { isUuid, teamId } from "@/domain/id"
import { collectConnection, pageOrDrain, pageSize } from "@/linear/connection"
import {
  TeamConnection,
  TeamLabelConnection,
  TeamMemberConnection,
  TeamPriority,
  TeamStateConnection,
} from "@/linear/decode/team"
import {
  issuePriorityValuesQuery,
  teamByIdQuery,
  teamByKeyQuery,
  teamByNameQuery,
  teamLabelsQuery,
  teamMembersQuery,
  teamStatesQuery,
  teamsQuery,
} from "@/linear/documents/team"

type TeamIdentity = {
  readonly id: Team["id"]
  readonly key: string
  readonly name: string
  readonly timezone: string
}

type TeamLookupVariables =
  | Pick<TeamByIdVariables, "id">
  | Pick<TeamByKeyVariables, "key">
  | Pick<TeamByNameVariables, "name">

type TeamReadOperations = {
  readonly list: (options: PageOptions) => Effect.Effect<Connection<Team>, LinearApiError>
  readonly byKey: (ref: string) => Effect.Effect<Team | undefined, LinearApiError>
  readonly byName: (name: string) => Effect.Effect<Team | undefined, LinearApiError>
  readonly byId: (id: Team["id"]) => Effect.Effect<Team | undefined, LinearApiError>
  readonly details: (team: TeamIdentity) => Effect.Effect<TeamDetail, LinearApiError>
}

const makeTeamOperations = (execute: LinearClientShape["execute"]): TeamReadOperations => {
  const list = Effect.fn("LinearTeam.list")(function* listTeams(options: PageOptions) {
    const fetchPage = (after: string | null) =>
      execute(
        teamsQuery,
        { first: options.limit, after } satisfies TeamsVariables,
        Schema.Struct({ teams: TeamConnection }),
      ).pipe(Effect.map((data) => data.teams))
    return yield* pageOrDrain(fetchPage, options)
  })

  const lookup = Effect.fn("LinearTeam.lookup")(function* lookupTeam(
    query: string,
    variables: TeamLookupVariables,
  ) {
    const teams = yield* collectConnection((after) =>
      execute(
        query,
        { ...variables, first: pageSize, after },
        Schema.Struct({ teams: TeamConnection }),
      ).pipe(Effect.map((data) => data.teams)),
    )
    return teams[0]
  })

  const byKey = Effect.fn("LinearTeam.byKey")(function* findTeamByKey(ref: string) {
    const byId = isUuid(ref)
    const variables: TeamLookupVariables = byId ? { id: teamId(ref) } : { key: ref }
    return yield* lookup(byId ? teamByIdQuery : teamByKeyQuery, variables)
  })

  const byName = Effect.fn("LinearTeam.byName")(function* findTeamByName(name: string) {
    return yield* lookup(teamByNameQuery, { name })
  })

  const byId = Effect.fn("LinearTeam.byId")(function* findTeamById(id: Team["id"]) {
    return yield* lookup(teamByIdQuery, { id })
  })

  const details = Effect.fn("LinearTeam.details")(function* fetchDetails(team: TeamIdentity) {
    const states = yield* collectConnection((after) =>
      execute(
        teamStatesQuery,
        { teamId: team.id, first: pageSize, after } satisfies TeamStatesVariables,
        Schema.Struct({ team: Schema.Struct({ states: TeamStateConnection }) }),
      ).pipe(Effect.map((data) => data.team.states)),
    )
    const labels = yield* collectConnection((after) =>
      execute(
        teamLabelsQuery,
        { teamId: team.id, first: pageSize, after } satisfies TeamLabelsVariables,
        Schema.Struct({ issueLabels: TeamLabelConnection }),
      ).pipe(Effect.map((data) => data.issueLabels)),
    )
    const members = yield* collectConnection((after) =>
      execute(
        teamMembersQuery,
        { teamId: team.id, first: pageSize, after } satisfies TeamMembersVariables,
        Schema.Struct({ team: Schema.Struct({ members: TeamMemberConnection }) }),
      ).pipe(Effect.map((data) => data.team.members)),
    )
    const priorityData = yield* execute(
      issuePriorityValuesQuery,
      {},
      Schema.Struct({
        issuePriorityValues: Schema.Array(TeamPriority),
      }),
    )
    return {
      ...team,
      states: Arr.sort(
        states,
        Order.mapInput(Order.Number, (state: (typeof states)[number]) => state.position),
      ),
      labels: Arr.map(labels, (label) => ({
        id: label.id,
        name: label.name,
        color: label.color,
        scope: label.team === null ? ("workspace" as const) : ("team" as const),
      })),
      members: Arr.map(
        Arr.filter(members, (member) => member.active),
        (member) => ({
          id: member.id,
          name: member.name,
          displayName: member.displayName,
          email: member.email,
        }),
      ),
      priorities: Arr.sort(
        priorityData.issuePriorityValues,
        Order.mapInput(
          Order.Number,
          (priority: (typeof priorityData.issuePriorityValues)[number]) => priority.priority,
        ),
      ),
    } satisfies TeamDetail
  })

  return { byId, byKey, byName, details, list }
}

export { makeTeamOperations, type TeamIdentity, type TeamReadOperations }
