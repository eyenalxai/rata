import { Effect, Ref } from "effect"

import type { ResolvedContext, ResolvedTeam } from "@/context/model"
import type {
  ContextResolveError,
  ContextResolverShape,
  NameRequest,
  ResolvedNames,
} from "@/context/resolve/model"
import type { TeamId } from "@/domain/id"
import type { TeamLabel, TeamState } from "@/linear/decode/team"

import {
  ContextLabelNotFoundError,
  ContextStateNotFoundError,
  findLabelByName,
  findStateByName,
  validNameText,
} from "@/context/model"
import { requireTeam } from "@/context/team-error"

type NameLookup = ResolvedNames & {
  readonly missingStates: readonly string[]
  readonly missingLabels: readonly string[]
}

type NameResolution = {
  readonly resolveNames: (
    context: ResolvedContext,
    request: NameRequest,
  ) => Effect.Effect<
    ResolvedNames,
    ContextResolveError | ContextLabelNotFoundError | ContextStateNotFoundError
  >
}

type NameResolutionDependencies = {
  readonly resolve: ContextResolverShape["resolve"]
}

const lookupNames = (context: ResolvedContext, request: NameRequest): NameLookup => {
  const states = new Map<string, TeamState>()
  const labels = new Map<string, TeamLabel>()
  const missingStates: string[] = []
  const missingLabels: string[] = []
  for (const name of request.states ?? []) {
    const state = findStateByName(context.states, name)
    if (state === undefined) {
      missingStates.push(name)
    } else {
      states.set(name.toLowerCase(), state)
    }
  }
  for (const name of request.labels ?? []) {
    const label = findLabelByName(context.labels, name)
    if (label === undefined) {
      missingLabels.push(name)
    } else {
      labels.set(name.toLowerCase(), label)
    }
  }
  return { states, labels, missingStates, missingLabels }
}

const namesComplete = (lookup: NameLookup): boolean =>
  lookup.missingStates.length === 0 && lookup.missingLabels.length === 0

const resolvedNames = (lookup: NameLookup): ResolvedNames => ({
  states: lookup.states,
  labels: lookup.labels,
})

const stateNotFound = (
  name: string,
  team: ResolvedTeam,
  states: readonly TeamState[],
): ContextStateNotFoundError => {
  const valid = states.map((state) => state.name)
  return new ContextStateNotFoundError({
    value: name,
    teamId: team.identity.id,
    valid,
    message: `No workflow state named ${name} in team ${team.identity.key}. ${validNameText("states", valid)}`,
  })
}

const labelNotFound = (
  name: string,
  team: ResolvedTeam,
  labels: readonly TeamLabel[],
): ContextLabelNotFoundError => {
  const valid = labels.map((label) => label.name)
  return new ContextLabelNotFoundError({
    value: name,
    teamId: team.identity.id,
    valid,
    message: `No label named ${name} in team ${team.identity.key}. ${validNameText("labels", valid)}`,
  })
}

const makeNameResolution = ({ resolve }: NameResolutionDependencies) =>
  Effect.gen(function* nameResolution() {
    const refreshedNameContexts = yield* Ref.make<ReadonlyMap<TeamId, ResolvedContext>>(new Map())

    const refreshNames = Effect.fn("ContextResolver.refreshNames")(function* refreshNameContext(
      team: ResolvedTeam,
    ): Effect.fn.Return<ResolvedContext, ContextResolveError> {
      const refreshed = (yield* Ref.get(refreshedNameContexts)).get(team.identity.id)
      if (refreshed !== undefined) {
        return refreshed
      }
      const context = yield* resolve({
        refresh: true,
        teamId: team.identity.id,
        viewer: false,
      })
      yield* Ref.update(refreshedNameContexts, (entries) =>
        new Map(entries).set(team.identity.id, context),
      )
      return context
    })

    const resolveNames = Effect.fn("ContextResolver.resolveNames")(function* resolveNames(
      context: ResolvedContext,
      request: NameRequest,
    ): Effect.fn.Return<
      ResolvedNames,
      ContextResolveError | ContextLabelNotFoundError | ContextStateNotFoundError
    > {
      const team = yield* requireTeam(context)
      const initial = lookupNames(context, request)
      if (namesComplete(initial)) {
        return resolvedNames(initial)
      }
      const refreshed = yield* refreshNames(team)
      const after = lookupNames(refreshed, request)
      const freshTeam = yield* requireTeam(refreshed)
      const [missingState] = after.missingStates
      if (missingState !== undefined) {
        return yield* stateNotFound(missingState, freshTeam, refreshed.states)
      }
      const [missingLabel] = after.missingLabels
      if (missingLabel !== undefined) {
        return yield* labelNotFound(missingLabel, freshTeam, refreshed.labels)
      }
      return resolvedNames(after)
    })

    return { resolveNames } satisfies NameResolution
  })

export { makeNameResolution }
