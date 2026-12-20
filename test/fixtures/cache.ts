import { Effect, Layer, Option, Redacted } from "effect"

import type { TeamDetail } from "@/linear/decode/team"
import type { Viewer } from "@/linear/decode/viewer"
import type { CacheCredential } from "@/local/context-cache"

import { ContextCache } from "@/local/context-cache"

type TeamCacheSeed = {
  readonly credential: CacheCredential
  readonly teamId: string
  readonly detail: TeamDetail
  readonly fetchedAt: number
}

type ViewerCacheSeed = {
  readonly credential: CacheCredential
  readonly viewer: Viewer
  readonly fetchedAt: number
}

type CacheSeed = {
  readonly teams?: readonly TeamCacheSeed[] | undefined
  readonly viewers?: readonly ViewerCacheSeed[] | undefined
}

const cacheCredential = (apiKey: string, profile: string | null = null): CacheCredential => ({
  profile: Option.fromNullOr(profile),
  key: Redacted.make(apiKey),
})

const seedCacheLayer = (seed: CacheSeed = {}) =>
  Layer.effectDiscard(
    Effect.gen(function* seedCache() {
      const cache = yield* ContextCache
      yield* Effect.forEach(
        seed.teams ?? [],
        (row) => cache.writeTeam(row.teamId, row.credential, row.detail, row.fetchedAt),
        { concurrency: 1, discard: true },
      )
      yield* Effect.forEach(
        seed.viewers ?? [],
        (row) => cache.writeViewer(row.credential, row.viewer, row.fetchedAt),
        { concurrency: 1, discard: true },
      )
    }),
  )

export { type CacheSeed, cacheCredential, seedCacheLayer, type TeamCacheSeed, type ViewerCacheSeed }
