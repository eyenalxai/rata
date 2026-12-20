import { Clock, Console, Context, Effect, Layer, Option, Ref } from "effect"

import type { AuthCredential } from "@/config/auth"
import type { RepoConfig } from "@/config/repo/model"
import type { ResolvedContext } from "@/context/model"
import type {
  ContextResolveError,
  ContextResolverShape,
  LinkedTeam,
  ResolvedTeamLink,
  ResolveOptions,
  ResolveTeamError,
  ResolveTeamOptions,
} from "@/context/resolve/model"
import type { TeamId } from "@/domain/id"
import type { Team } from "@/linear/decode/team"

import { TeamResolutionError, TeamService } from "@/api/team"
import { Auth } from "@/config/auth"
import { RepoConfigService } from "@/config/repo"
import { RepositoryIdentity } from "@/config/repo-identity"
import { missingWarning, resolveLinkedTeam, storedTeamLink } from "@/context/linked-team"
import { resolveKey } from "@/context/memo-key"
import { teamAge } from "@/context/model"
import { makeNameResolution } from "@/context/resolve/names"
import { makeContextSources } from "@/context/resolve/sources"
import { makeViewerLoader } from "@/context/resolve/viewer"
import { missingTeamError, requireTeamError } from "@/context/team-error"
import { issueDefaults } from "@/domain/issue-defaults"
import { LinearGateway } from "@/linear/gateway"
import { ContextCache } from "@/local/context-cache"

class ContextResolver extends Context.Service<ContextResolver, ContextResolverShape>()(
  "rata-cli/context/resolve/ContextResolver",
) {}

const layer = Layer.effect(
  ContextResolver,
  Effect.gen(function* contextResolverLayer() {
    const auth = yield* Auth
    const gateway = yield* LinearGateway
    const teams = yield* TeamService
    const repoConfig = yield* RepoConfigService
    const identity = yield* RepositoryIdentity
    const cache = yield* ContextCache
    const memo = yield* Ref.make<ReadonlyMap<string, ResolvedContext>>(new Map())

    const loadViewer = makeViewerLoader({ cache, gateway })

    const { loadConfig, loadViewerFor, locateRoot } = makeContextSources({
      identity,
      loadViewer,
      repoConfig,
    })

    const loadDetail = Effect.fn("ContextResolver.loadDetail")(function* loadTeamDetail(
      teamId: TeamId,
      team: Team | null,
      credential: AuthCredential,
      refresh: boolean,
      now: number,
    ) {
      if (!refresh) {
        const cached = yield* cache.readTeam(teamId, credential, now)
        if (Option.isSome(cached)) {
          return {
            identity: {
              id: cached.value.detail.id,
              key: cached.value.detail.key,
              name: cached.value.detail.name,
              timezone: cached.value.detail.timezone,
            },
            detail: cached.value.detail,
            ageSeconds: teamAge(cached.value.fetchedAt, now),
            fetchedAt: cached.value.fetchedAt,
          }
        }
      }
      const resolved = team ?? (yield* teams.byId(teamId))
      const detail = yield* gateway.team.details(resolved)
      yield* cache.writeTeam(teamId, credential, detail, now)
      return {
        identity: resolved,
        detail,
        ageSeconds: 0,
        fetchedAt: now,
      }
    })

    const loadTeamByRef = Effect.fn("ContextResolver.loadTeamByRef")(function* loadTeamByReference(
      ref: string,
      credential: AuthCredential,
      refresh: boolean,
      now: number,
    ) {
      const team = yield* teams.byKey(ref)
      return yield* loadDetail(team.id, team, credential, refresh, now)
    })

    const resolveLinked = Effect.fn("ContextResolver.resolveLinked")(
      function* resolveLinkedTeamContext(
        config: RepoConfig | undefined,
        credential: AuthCredential,
        refresh: boolean,
        now: number,
      ): Effect.fn.Return<LinkedTeam, ContextResolveError> {
        const link = storedTeamLink(config)
        if (link.kind === "canonical" && !refresh) {
          const cached = yield* cache.readTeam(link.id, credential, now)
          if (Option.isSome(cached)) {
            const { id, key, name, timezone } = cached.value.detail
            return {
              missing: false,
              team: {
                identity: { id, key, name, timezone },
                detail: cached.value.detail,
                ageSeconds: teamAge(cached.value.fetchedAt, now),
                fetchedAt: cached.value.fetchedAt,
              },
              warning: null,
            }
          }
        }
        const resolved = yield* resolveLinkedTeam(config, repoConfig, teams)
        if (resolved.kind === "unlinked") {
          return { missing: false, team: null, warning: null }
        }
        if (resolved.kind === "legacy" || resolved.kind === "missing") {
          return { missing: true, team: null, warning: resolved.warning }
        }
        const loaded = yield* loadDetail(
          resolved.team.id,
          resolved.team,
          credential,
          true,
          now,
        ).pipe(Effect.catchTag("TeamNotFoundError", () => Effect.succeed(null)))
        if (loaded === null) {
          return {
            missing: true,
            team: null,
            warning: missingWarning(resolved.team.key),
          }
        }
        return { missing: false, team: loaded, warning: resolved.warning }
      },
    )

    const resolveContextTeam = Effect.fn("ContextResolver.resolveContextTeam")(
      function* resolveContextTeam(
        options: ResolveOptions,
        config: RepoConfig | undefined,
        credential: AuthCredential,
        now: number,
      ) {
        if (options.withTeam === false) {
          return { missing: false, team: null, warning: null }
        }
        if (options.teamId !== undefined) {
          return {
            missing: false,
            team: yield* loadDetail(
              options.teamId,
              null,
              credential,
              options.refresh === true,
              now,
            ),
            warning: null,
          }
        }
        if (options.team === undefined) {
          return yield* resolveLinked(config, credential, options.refresh === true, now)
        }
        return {
          missing: false,
          team: yield* loadTeamByRef(options.team, credential, options.refresh === true, now),
          warning: null,
        }
      },
    )

    const buildContext = Effect.fn("ContextResolver.buildContext")(function* buildResolvedContext(
      options: ResolveOptions,
    ): Effect.fn.Return<ResolvedContext, ContextResolveError> {
      const resolvedAuth = yield* auth.require
      const now = yield* Clock.currentTimeMillis
      const profile = Option.getOrNull(resolvedAuth.profile)
      const credential: AuthCredential = { profile: resolvedAuth.profile, key: resolvedAuth.key }
      const root = yield* locateRoot()
      const withTeam = options.withTeam !== false
      const loadedConfig = yield* loadConfig(withTeam)
      const config = Option.getOrUndefined(loadedConfig)
      const viewer = yield* loadViewerFor(options, credential, now)
      const resolvedTeam = yield* resolveContextTeam(options, config, credential, now)
      if (options.requireTeam === true && resolvedTeam.team === null) {
        return yield* requireTeamError(resolvedTeam.missing, config?.team ?? config?.teamId ?? null)
      }
      const detail = resolvedTeam.team?.detail ?? null
      return {
        root,
        profile,
        keySource: resolvedAuth.keySource,
        viewer,
        team: resolvedTeam.team,
        states: detail?.states ?? [],
        labels: detail?.labels ?? [],
        defaults: issueDefaults(config),
        project: config?.project ?? null,
        storedTeam: config?.team ?? config?.teamId ?? null,
        teamMissing: resolvedTeam.missing,
        warning: resolvedTeam.warning,
      }
    })

    const viewer = Effect.fn("ContextResolver.viewer")(function* resolveViewer(
      context: ResolvedContext,
    ) {
      if (context.viewer !== null) {
        return context.viewer
      }
      const resolvedAuth = yield* auth.require
      const now = yield* Clock.currentTimeMillis
      const credential: AuthCredential = { profile: resolvedAuth.profile, key: resolvedAuth.key }
      return yield* loadViewer(credential, false, now)
    })

    const resolveTeam = Effect.fn("ContextResolver.resolveTeam")(function* resolveTeamLink(
      options: ResolveTeamOptions = {},
    ): Effect.fn.Return<ResolvedTeamLink, ResolveTeamError> {
      if (options.team !== undefined) {
        const team = yield* teams.byKey(options.team)
        return { team, warning: null }
      }
      const stored = yield* loadConfig(true)
      const state = yield* resolveLinkedTeam(Option.getOrUndefined(stored), repoConfig, teams)
      if (state.kind === "unlinked") {
        return yield* new TeamResolutionError({
          message: options.unlinkedMessage ?? "No team. Pass --team, or run `rata admin link`.",
        })
      }
      if (state.kind === "legacy" || state.kind === "missing") {
        return yield* missingTeamError(state.stored)
      }
      if (state.warning !== null) {
        yield* Console.error(`warning: ${state.warning}`)
      }
      return { team: state.team, warning: state.warning }
    })

    const nameResolution = yield* makeNameResolution()

    const resolve = Effect.fn("ContextResolver.resolve")(function* resolveContext(
      options: ResolveOptions = {},
    ): Effect.fn.Return<ResolvedContext, ContextResolveError> {
      const key = resolveKey(options)
      const cached = (yield* Ref.get(memo)).get(key)
      if (options.refresh !== true && cached !== undefined) {
        if (options.requireTeam === true && cached.team === null) {
          return yield* requireTeamError(cached.teamMissing, cached.storedTeam)
        }
        return cached
      }
      if (options.refresh === true) {
        yield* Ref.set(memo, new Map())
        yield* nameResolution.reset()
      }
      const context = yield* buildContext(options)
      yield* Ref.update(memo, (entries) => new Map(entries).set(key, context))
      if (options.refresh === true) {
        yield* nameResolution.remember(context)
      }
      return context
    })

    yield* nameResolution.connect(resolve)

    return ContextResolver.of({
      resolve,
      resolveNames: nameResolution.resolveNames,
      resolveTeam,
      viewer,
    })
  }),
)

export { ContextResolver, layer }
