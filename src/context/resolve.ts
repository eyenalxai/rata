import { Clock, Context, Effect, Layer, Option, Ref } from "effect"

import type { RepoConfig } from "@/config/repo/model"
import type { ResolvedContext } from "@/context/model"
import type {
  ContextResolveError,
  ContextResolverShape,
  LinkedTeam,
  ResolveOptions,
} from "@/context/resolve/model"
import type { TeamId } from "@/domain/id"
import type { Team } from "@/linear/decode/team"
import type { CacheCredential } from "@/local/context-cache"

import { TeamService } from "@/api/team"
import { missingWarning, repairStoredLink, resolveLinkedTeam } from "@/api/team/link"
import { Auth } from "@/config/auth"
import { RepoConfigService } from "@/config/repo"
import { RepositoryIdentity } from "@/config/repo-identity"
import { resolveKey } from "@/context/memo-key"
import { teamAge } from "@/context/model"
import { makeNameResolution } from "@/context/resolve/names"
import { makeContextSources } from "@/context/resolve/sources"
import { makeViewerLoader } from "@/context/resolve/viewer"
import { requireTeamError } from "@/context/team-error"
import { isUuid } from "@/domain/id"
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
      credential: CacheCredential,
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
      credential: CacheCredential,
      refresh: boolean,
      now: number,
    ) {
      const team = yield* teams.byKey(ref)
      return yield* loadDetail(team.id, team, credential, refresh, now)
    })

    const resolveLinked = Effect.fn("ContextResolver.resolveLinked")(
      function* resolveLinkedTeamContext(
        config: RepoConfig | undefined,
        credential: CacheCredential,
        refresh: boolean,
        now: number,
      ): Effect.fn.Return<LinkedTeam, ContextResolveError> {
        if (config === undefined || (config.team === undefined && config.teamId === undefined)) {
          return { missing: false, team: null, warning: null }
        }
        const storedId =
          config.teamId ??
          (config.team !== undefined && isUuid(config.team) ? config.team : undefined)
        if (!refresh && storedId !== undefined) {
          const cached = yield* cache.readTeam(storedId, credential, now)
          if (Option.isSome(cached)) {
            const { id, key, name, timezone } = cached.value.detail
            const cachedIdentity = { id, key, name, timezone }
            const warning = yield* repairStoredLink(repoConfig, config, cachedIdentity, false)
            return {
              missing: false,
              team: {
                identity: cachedIdentity,
                detail: cached.value.detail,
                ageSeconds: teamAge(cached.value.fetchedAt, now),
                fetchedAt: cached.value.fetchedAt,
              },
              warning,
            }
          }
        }
        const linked = yield* resolveLinkedTeam(config, teams)
        if (linked.kind === "unlinked") {
          return { missing: false, team: null, warning: null }
        }
        if (linked.kind === "missing") {
          return {
            missing: true,
            team: null,
            warning: missingWarning(linked.stored, linked.isId),
          }
        }
        const loaded = yield* loadDetail(
          linked.linked.team.id,
          linked.linked.team,
          credential,
          true,
          now,
        ).pipe(Effect.catchTag("TeamNotFoundError", () => Effect.succeed(null)))
        if (loaded === null) {
          return {
            missing: true,
            team: null,
            warning: missingWarning(linked.linked.team.key),
          }
        }
        const warning = yield* repairStoredLink(repoConfig, config, loaded.detail, true)
        return { missing: false, team: loaded, warning }
      },
    )

    const resolveContextTeam = Effect.fn("ContextResolver.resolveContextTeam")(
      function* resolveContextTeam(
        options: ResolveOptions,
        config: RepoConfig | undefined,
        credential: CacheCredential,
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
      const credential: CacheCredential = { profile: resolvedAuth.profile, key: resolvedAuth.key }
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
      const credential: CacheCredential = { profile: resolvedAuth.profile, key: resolvedAuth.key }
      return yield* loadViewer(credential, false, now)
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

    return ContextResolver.of({ resolve, resolveNames: nameResolution.resolveNames, viewer })
  }),
)

export { ContextResolver, layer }
