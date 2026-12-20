import { Array as Arr, Effect, Ref, String as Str } from "effect"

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
  readonly connect: (resolve: ContextResolverShape["resolve"]) => Effect.Effect<void>
  readonly remember: (context: ResolvedContext) => Effect.Effect<void>
  readonly reset: () => Effect.Effect<void>
  readonly resolveNames: (
    context: ResolvedContext,
    request: NameRequest,
  ) => Effect.Effect<
    ResolvedNames,
    ContextResolveError | ContextLabelNotFoundError | ContextStateNotFoundError
  >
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
      states.set(Str.toLowerCase(name), state)
    }
  }
  for (const name of request.labels ?? []) {
    const label = findLabelByName(context.labels, name)
    if (label === undefined) {
      missingLabels.push(name)
    } else {
      labels.set(Str.toLowerCase(name), label)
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
  const valid = Arr.map(states, (state) => state.name)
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
  const valid = Arr.map(labels, (label) => label.name)
  return new ContextLabelNotFoundError({
    value: name,
    teamId: team.identity.id,
    valid,
    message: `No label named ${name} in team ${team.identity.key}. ${validNameText("labels", valid)}`,
  })
}

const makeNameResolution = (): Effect.Effect<NameResolution> =>
  Effect.gen(function* nameResolution() {
    const refreshedNameContexts = yield* Ref.make<ReadonlyMap<TeamId, ResolvedContext>>(new Map())
    const resolveRef = yield* Ref.make<ContextResolverShape["resolve"] | null>(null)

    const connect = (resolve: ContextResolverShape["resolve"]): Effect.Effect<void> =>
      Ref.set(resolveRef, resolve)

    const remember = (context: ResolvedContext): Effect.Effect<void> => {
      const team = context.team
      return team === null
        ? Effect.void
        : Ref.update(refreshedNameContexts, (entries) =>
            new Map(entries).set(team.identity.id, context),
          )
    }

    const reset = (): Effect.Effect<void> => Ref.set(refreshedNameContexts, new Map())

    const refreshNames = Effect.fn("ContextResolver.refreshNames")(function* refreshNameContext(
      team: ResolvedTeam,
    ): Effect.fn.Return<ResolvedContext, ContextResolveError> {
      const resolve = yield* Ref.get(resolveRef)
      if (resolve === null) {
        return yield* Effect.die("The context resolver used name resolution before connect.")
      }
      return yield* resolve({ refresh: true, teamId: team.identity.id, viewer: false })
    })

    const resolveNames = Effect.fn("ContextResolver.resolveNames")(function* resolveNames(
      context: ResolvedContext,
      request: NameRequest,
    ): Effect.fn.Return<
      ResolvedNames,
      ContextResolveError | ContextLabelNotFoundError | ContextStateNotFoundError
    > {
      const team = yield* requireTeam(context)
      const remembered = (yield* Ref.get(refreshedNameContexts)).get(team.identity.id)
      const current = remembered ?? context
      const initial = lookupNames(current, request)
      if (namesComplete(initial)) {
        return resolvedNames(initial)
      }
      const refreshed = remembered === undefined ? yield* refreshNames(team) : current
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

    return { connect, remember, reset, resolveNames } satisfies NameResolution
  })

export { makeNameResolution }
