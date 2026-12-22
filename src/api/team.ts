import type { Redacted } from "effect"

import { Context, Effect, Layer, Schema } from "effect"

import type { Connection, PageOptions } from "@/linear/connection"
import type { Team, TeamDetail } from "@/linear/decode/team"
import type { LinearApiError } from "@/linear/errors"
import type { LinearGatewayShape } from "@/linear/gateway"
import type { TeamCreateInput } from "@/linear/input"
import type { MutationRunner } from "@/linear/mutation"
import type {
  TeamCreateVariables,
  TeamDeleteVariables,
  TeamUpdateVariables,
} from "@/linear/variables"

import { teamCreateMutation, teamDeleteMutation, teamUpdateMutation } from "@/api/team/queries"
import { isUuid, teamId } from "@/domain/id"
import { DeletePayload, TeamWritePayload } from "@/linear/decode/team"
import { LinearGateway } from "@/linear/gateway"
import { makeGatewayMutationRunner, mutationValue } from "@/linear/mutation"

class TeamNotFoundError extends Schema.TaggedError<
  TeamNotFoundError,
  { readonly brand: unique symbol }
>()("TeamNotFoundError", {
  code: Schema.tag("not_found"),
  key: Schema.String,
  message: Schema.String,
}) {}

class TeamResolutionError extends Schema.TaggedError<
  TeamResolutionError,
  { readonly brand: unique symbol }
>()("TeamResolutionError", {
  code: Schema.tag("not_linked"),
  message: Schema.String,
}) {}

type TeamCreateOptions = {
  readonly name: string
  readonly key?: string | undefined
  readonly description?: string | undefined
  readonly copySettingsFrom?: string | undefined
  readonly timezone?: string | undefined
}

type DeletedTeam = {
  readonly id: Team["id"]
  readonly key: string
  readonly name: string
}

type TeamOperations = {
  readonly list: (options: PageOptions) => Effect.Effect<Connection<Team>, LinearApiError>
  readonly byKey: (ref: string) => Effect.Effect<Team, LinearApiError | TeamNotFoundError>
  readonly byName: (name: string) => Effect.Effect<Team, LinearApiError | TeamNotFoundError>
  readonly byId: (id: Team["id"]) => Effect.Effect<Team, LinearApiError | TeamNotFoundError>
  readonly details: (ref: string) => Effect.Effect<TeamDetail, LinearApiError | TeamNotFoundError>
  readonly create: (
    options: TeamCreateOptions,
  ) => Effect.Effect<Team, LinearApiError | TeamNotFoundError>
  readonly updateTimezone: (team: Team, timezone: string) => Effect.Effect<Team, LinearApiError>
  readonly delete: (team: Team) => Effect.Effect<DeletedTeam, LinearApiError>
}

type TeamServiceShape = TeamOperations & {
  readonly withKey: (apiKey: Redacted.Redacted) => TeamOperations
}

const requireTeam = (
  ref: string,
  lookup: Effect.Effect<Team | undefined, LinearApiError>,
  byId: boolean,
): Effect.Effect<Team, LinearApiError | TeamNotFoundError> =>
  lookup.pipe(
    Effect.filterOrFail(
      (team): team is Team => team !== undefined,
      () =>
        new TeamNotFoundError({
          key: ref,
          message: byId ? `No team with id ${ref}.` : `No team with key ${ref}.`,
        }),
    ),
  )

const makeTeamOperations = (
  gateway: LinearGatewayShape,
  mutations: MutationRunner,
): TeamOperations => {
  const list = Effect.fn("TeamService.list")(function* listTeams(options: PageOptions) {
    return yield* gateway.team.list(options)
  })

  const byKey = Effect.fn("TeamService.byKey")(function* findTeam(ref: string) {
    return yield* requireTeam(ref, gateway.team.byKey(ref), isUuid(ref))
  })

  const byName = Effect.fn("TeamService.byName")(function* findTeamByName(name: string) {
    const team = yield* gateway.team.byName(name)
    if (team === undefined) {
      return yield* new TeamNotFoundError({
        key: name,
        message: `No team named ${name}.`,
      })
    }
    return team
  })

  const byId = Effect.fn("TeamService.byId")(function* findTeamById(id: Team["id"]) {
    const team = yield* gateway.team.byId(id)
    if (team === undefined) {
      return yield* new TeamNotFoundError({
        key: id,
        message: `No team with id ${id}.`,
      })
    }
    return team
  })

  const details = Effect.fn("TeamService.details")(function* teamDetails(ref: string) {
    const team = yield* byKey(ref)
    return yield* gateway.team.details(team)
  })

  const create = Effect.fn("TeamService.create")(function* createTeam(options: TeamCreateOptions) {
    const input: TeamCreateInput = {
      name: options.name,
      ...(options.key === undefined ? null : { key: options.key }),
      ...(options.description === undefined ? null : { description: options.description }),
      ...(options.timezone === undefined ? null : { timezone: options.timezone }),
    }
    const copySettingsFromTeamId =
      options.copySettingsFrom === undefined
        ? undefined
        : isUuid(options.copySettingsFrom)
          ? teamId(options.copySettingsFrom)
          : (yield* byKey(options.copySettingsFrom)).id
    const variables: TeamCreateVariables = {
      input,
      ...(copySettingsFromTeamId === undefined ? null : { copySettingsFromTeamId }),
    }
    return yield* mutations.run({
      document: teamCreateMutation,
      variables,
      response: Schema.Struct({ teamCreate: TeamWritePayload }),
      select: (payload) => mutationValue(payload.teamCreate.success, payload.teamCreate.team),
      message: `Linear did not create the team ${options.name}.`,
    })
  })

  const updateTimezone = Effect.fn("TeamService.updateTimezone")(function* updateTeamTimezone(
    team: Team,
    timezone: string,
  ) {
    return yield* mutations.run({
      document: teamUpdateMutation,
      variables: { id: team.id, input: { timezone } } satisfies TeamUpdateVariables,
      response: Schema.Struct({ teamUpdate: TeamWritePayload }),
      select: (payload) => mutationValue(payload.teamUpdate.success, payload.teamUpdate.team),
      message: `Linear did not update the timezone of the team ${team.key}.`,
    })
  })

  const deleteTeam = Effect.fn("TeamService.delete")(function* deleteTeam(team: Team) {
    const entityId = yield* mutations.run({
      document: teamDeleteMutation,
      variables: { id: team.id } satisfies TeamDeleteVariables,
      response: Schema.Struct({ teamDelete: DeletePayload }),
      select: (payload) => mutationValue(payload.teamDelete.success, payload.teamDelete.entityId),
      message: `Linear did not delete the team ${team.key}.`,
    })
    return { id: teamId(entityId), key: team.key, name: team.name }
  })

  return { byId, byKey, byName, create, delete: deleteTeam, details, list, updateTimezone }
}

class TeamService extends Context.Service<TeamService, TeamServiceShape>()(
  "rata-cli/api/team/TeamService",
) {}

const layer = Layer.effect(
  TeamService,
  Effect.gen(function* teamServiceLayer() {
    const gateway = yield* LinearGateway
    return TeamService.of({
      ...makeTeamOperations(gateway, makeGatewayMutationRunner(gateway)),
      withKey: (apiKey) => {
        const scoped = gateway.withKey(apiKey)
        return makeTeamOperations(scoped, makeGatewayMutationRunner(scoped))
      },
    })
  }),
)

export {
  type DeletedTeam,
  layer,
  type TeamCreateOptions,
  TeamNotFoundError,
  type TeamOperations,
  TeamResolutionError,
  TeamService,
}
