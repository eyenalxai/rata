import { Effect, Layer, Option, Redacted } from "effect"

import type { AuthCredential } from "@/config/auth"
import type { TeamId } from "@/domain/id"
import type { TeamDetail } from "@/linear/decode/team"
import type { Viewer } from "@/linear/decode/viewer"

import { Database } from "@/db/database"
import { contextCache, viewerCache } from "@/db/schema"
import { ContextCache } from "@/local/context-cache"

type TeamCacheSeed = {
  readonly credential: AuthCredential
  readonly teamId: TeamId
  readonly detail: TeamDetail
  readonly fetchedAt: number
}

type ViewerCacheSeed = {
  readonly credential: AuthCredential
  readonly viewer: Viewer
  readonly fetchedAt: number
}

type CacheSeed = {
  readonly teams?: readonly TeamCacheSeed[] | undefined
  readonly viewers?: readonly ViewerCacheSeed[] | undefined
}

const cacheCredential = (apiKey: string, profile: string | null = null): AuthCredential => ({
  profile: Option.fromNullOr(profile),
  key: Redacted.make(apiKey),
})

const verifyCacheSeed = (
  storedTeams: number,
  teams: number,
  storedViewers: number,
  viewers: number,
): Effect.Effect<void> =>
  storedTeams === teams && storedViewers === viewers
    ? Effect.void
    : Effect.die(
        `Cache fixture seed failed: expected ${teams} team rows and ${viewers} viewer rows, found ${storedTeams} and ${storedViewers}.`,
      )

const seedCacheLayer = (seed: CacheSeed = {}) =>
  Layer.effectDiscard(
    Effect.gen(function* seedCache() {
      const cache = yield* ContextCache
      const teams = seed.teams ?? []
      const viewers = seed.viewers ?? []
      yield* Effect.forEach(
        teams,
        (row) => cache.writeTeam(row.teamId, row.credential, row.detail, row.fetchedAt),
        { concurrency: 1, discard: true },
      )
      yield* Effect.forEach(
        viewers,
        (row) => cache.writeViewer(row.credential, row.viewer, row.fetchedAt),
        { concurrency: 1, discard: true },
      )
      if (teams.length > 0 || viewers.length > 0) {
        const database = yield* Database
        const opened = yield* database.open
        const storedTeams = yield* opened.drizzle.select().from(contextCache).all()
        const storedViewers = yield* opened.drizzle.select().from(viewerCache).all()
        yield* verifyCacheSeed(
          storedTeams.length,
          teams.length,
          storedViewers.length,
          viewers.length,
        )
      }
    }),
  )

export { type CacheSeed, cacheCredential, seedCacheLayer, type TeamCacheSeed, type ViewerCacheSeed }
