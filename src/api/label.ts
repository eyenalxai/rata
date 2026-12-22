import type { Redacted } from "effect"

import { Context, Effect, Layer, Schema } from "effect"

import type { TeamNotFoundError, TeamResolutionError } from "@/api/team"
import type { RepoConfigError } from "@/config/repo"
import type { Label } from "@/domain/label"
import type { Connection, PageOptions } from "@/linear/connection"
import type { LinearApiError } from "@/linear/errors"
import type { LinearGatewayShape } from "@/linear/gateway"
import type { IssueLabelCreateInput, IssueLabelUpdateInput } from "@/linear/input"
import type { MutationRunner } from "@/linear/mutation"
import type { CreateLabelVariables, UpdateLabelVariables } from "@/linear/variables"

import { createLabelMutation, updateLabelMutation } from "@/api/label/queries"
import { reportWarning } from "@/context/linked-team"
import { ContextResolver } from "@/context/resolve"
import { isUuid, TeamId } from "@/domain/id"
import { findLabelByName } from "@/domain/label"
import { collectConnection, pageSize } from "@/linear/connection"
import { LabelPayload } from "@/linear/decode/label"
import { LinearGateway } from "@/linear/gateway"
import { makeGatewayMutationRunner, mutationValue } from "@/linear/mutation"

class LabelNotFoundError extends Schema.TaggedError<
  LabelNotFoundError,
  { readonly brand: unique symbol }
>()("LabelNotFoundError", {
  code: Schema.tag("not_found"),
  labelName: Schema.String,
  teamId: TeamId,
  message: Schema.String,
}) {}

class LabelCreateError extends Schema.TaggedError<
  LabelCreateError,
  { readonly brand: unique symbol }
>()("LabelCreateError", {
  code: Schema.tag("conflict"),
  labelName: Schema.String,
  message: Schema.String,
}) {}

class LabelExistsError extends Schema.TaggedError<
  LabelExistsError,
  { readonly brand: unique symbol }
>()("LabelExistsError", {
  code: Schema.tag("conflict"),
  labelName: Schema.String,
  existingName: Schema.String,
  message: Schema.String,
}) {}

class LabelUpdateError extends Schema.TaggedError<
  LabelUpdateError,
  { readonly brand: unique symbol }
>()("LabelUpdateError", {
  code: Schema.tag("conflict"),
  ref: Schema.String,
  message: Schema.String,
}) {}

const labelNotFoundError = (teamId: TeamId, name: string): LabelNotFoundError =>
  new LabelNotFoundError({
    labelName: name,
    teamId,
    message: `No label named ${name} in team ${teamId} or the workspace. Run \`rata admin label list --team <team key>\` to see the labels.`,
  })

const existingResult = (label: Label): LabelCreateResult => ({ label, created: false })

const isCreateConflict = (error: LabelCreateError | LinearApiError): boolean =>
  error._tag === "LabelCreateError" ||
  (error._tag === "LinearGraphQLError" && error.code === "conflict")

type LabelCreateOptions = {
  readonly name: string
  readonly color?: string | undefined
  readonly team?: string | undefined
  readonly ifNotExists?: boolean | undefined
}

type LabelCreateResult = {
  readonly label: Label
  readonly created: boolean
}

type LabelUpdateOptions = {
  readonly name?: string | undefined
  readonly color?: string | undefined
  readonly team?: string | undefined
}

type LabelWriteError =
  | LabelCreateError
  | LabelExistsError
  | LabelNotFoundError
  | LabelUpdateError
  | LinearApiError
  | RepoConfigError
  | TeamNotFoundError
  | TeamResolutionError

type LabelOperations = {
  readonly list: (
    teamId: TeamId,
    options: PageOptions,
  ) => Effect.Effect<Connection<Label>, LinearApiError>
  readonly listAvailable: (
    teamId: TeamId,
    options: PageOptions,
  ) => Effect.Effect<Connection<Label>, LinearApiError>
  readonly byName: (
    teamId: TeamId,
    name: string,
  ) => Effect.Effect<Label, LabelNotFoundError | LinearApiError>
  readonly create: (
    options: LabelCreateOptions,
  ) => Effect.Effect<LabelCreateResult, LabelWriteError>
  readonly update: (
    ref: string,
    options: LabelUpdateOptions,
  ) => Effect.Effect<Label, LabelWriteError>
}

const makeLabelOperations = (
  gateway: LinearGatewayShape,
  mutations: MutationRunner,
  contexts: ContextResolver["Service"],
): LabelOperations => {
  const list = Effect.fn("LabelService.list")(function* listLabels(
    teamId: TeamId,
    options: PageOptions,
  ) {
    return yield* gateway.label.list(teamId, options)
  })

  const listAvailable = Effect.fn("LabelService.listAvailable")(function* listAvailableLabels(
    teamId: TeamId,
    options: PageOptions,
  ) {
    return yield* gateway.label.listAvailable(teamId, options)
  })

  const lookupLabel = Effect.fn("LabelService.lookupLabel")(function* lookupLabel(
    teamId: TeamId,
    name: string,
  ) {
    const available = yield* collectConnection((after) =>
      listAvailable(teamId, { after, limit: pageSize }),
    )
    return findLabelByName(available, name)
  })

  const byName = Effect.fn("LabelService.byName")(function* byName(teamId: TeamId, name: string) {
    const match = yield* lookupLabel(teamId, name)
    if (match === undefined) {
      return yield* labelNotFoundError(teamId, name)
    }
    return match
  })

  const create = Effect.fn("LabelService.create")(function* createLabel(
    options: LabelCreateOptions,
  ) {
    const resolved = yield* contexts.resolveTeam({ team: options.team })
    yield* reportWarning(resolved.warning)
    const teamId = resolved.team.id
    const existing = yield* lookupLabel(teamId, options.name)
    if (existing !== undefined) {
      if (options.ifNotExists === true) {
        return existingResult(existing)
      }
      return yield* new LabelExistsError({
        labelName: options.name,
        existingName: existing.name,
        message: `The label \`${existing.name}\` already exists.`,
      })
    }
    const input: IssueLabelCreateInput = {
      name: options.name,
      teamId,
      ...(options.color === undefined ? null : { color: options.color }),
    }
    const created = mutations.run({
      document: createLabelMutation,
      variables: { input } satisfies CreateLabelVariables,
      response: Schema.Struct({ issueLabelCreate: LabelPayload }),
      select: (payload) =>
        mutationValue(payload.issueLabelCreate.success, payload.issueLabelCreate.issueLabel),
      message: `Linear did not create the label ${options.name}.`,
      failure: (message) => new LabelCreateError({ labelName: options.name, message }),
    })
    if (options.ifNotExists !== true) {
      return { label: yield* created, created: true }
    }
    const existingAfterConflict = byName(teamId, options.name).pipe(Effect.map(existingResult))
    return yield* created.pipe(
      Effect.map((label) => ({ label, created: true })),
      Effect.catchIf(isCreateConflict, () => existingAfterConflict),
    )
  })

  const update = Effect.fn("LabelService.update")(function* updateLabel(
    ref: string,
    options: LabelUpdateOptions,
  ) {
    let id = ref
    if (isUuid(ref)) {
      if (options.team !== undefined) {
        const resolved = yield* contexts.resolveTeam({ team: options.team })
        yield* reportWarning(resolved.warning)
      }
    } else {
      const resolved = yield* contexts.resolveTeam({ team: options.team })
      yield* reportWarning(resolved.warning)
      const match = yield* byName(resolved.team.id, ref)
      id = match.id
    }
    const input: IssueLabelUpdateInput = {
      ...(options.name === undefined ? null : { name: options.name }),
      ...(options.color === undefined ? null : { color: options.color }),
    }
    return yield* mutations.run({
      document: updateLabelMutation,
      variables: { id, input } satisfies UpdateLabelVariables,
      response: Schema.Struct({ issueLabelUpdate: LabelPayload }),
      select: (payload) =>
        mutationValue(payload.issueLabelUpdate.success, payload.issueLabelUpdate.issueLabel),
      message: `Linear did not update the label ${ref}.`,
      failure: (message) => new LabelUpdateError({ ref, message }),
    })
  })

  return { byName, create, list, listAvailable, update }
}

class LabelService extends Context.Service<
  LabelService,
  LabelOperations & { readonly withKey: (apiKey: Redacted.Redacted) => LabelOperations }
>()("rata-cli/api/label/LabelService") {}

const layer = Layer.effect(
  LabelService,
  Effect.gen(function* labelServiceLayer() {
    const gateway = yield* LinearGateway
    const contexts = yield* ContextResolver
    return LabelService.of({
      ...makeLabelOperations(gateway, makeGatewayMutationRunner(gateway), contexts),
      withKey: (apiKey) => {
        const scoped = gateway.withKey(apiKey)
        return makeLabelOperations(scoped, makeGatewayMutationRunner(scoped), contexts)
      },
    })
  }),
)

export {
  LabelCreateError,
  type LabelCreateOptions,
  type LabelCreateResult,
  LabelExistsError,
  labelNotFoundError,
  LabelNotFoundError,
  type LabelOperations,
  LabelService,
  LabelUpdateError,
  type LabelUpdateOptions,
  type LabelWriteError,
  layer,
}
