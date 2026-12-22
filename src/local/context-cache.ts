import type { SQLiteColumn } from "drizzle-orm/sqlite-core"

import { and, eq, gte, lte } from "drizzle-orm"
import { Console, Context, Effect, Layer, Option, Redacted, Schema } from "effect"
import { createHash } from "node:crypto"

import type { AuthCredential } from "@/config/auth"

import { Database } from "@/db/database"
import { contextCache, viewerCache } from "@/db/schema"
import { isUuid } from "@/domain/id"
import { TeamDetail } from "@/linear/decode/team"
import { Viewer } from "@/linear/decode/viewer"

const contextCacheTtlMillis = 7 * 24 * 60 * 60 * 1000

const TeamDetailJson = Schema.fromJsonString(TeamDetail)
const ViewerJson = Schema.fromJsonString(Viewer)

type CachedTeamDetail = {
  readonly detail: TeamDetail
  readonly fetchedAt: number
}

type CachedViewer = {
  readonly viewer: Viewer
  readonly fetchedAt: number
}

class ContextCacheError extends Schema.TaggedError<
  ContextCacheError,
  { readonly brand: unique symbol }
>()("ContextCacheError", {
  code: Schema.tag("internal"),
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

const describeQueryFailure =
  (action: string) =>
  (cause: unknown): ContextCacheError =>
    new ContextCacheError({ message: `Could not ${action} the context cache.`, cause })

const describeEncodeFailure =
  (subject: string) =>
  (cause: unknown): ContextCacheError =>
    new ContextCacheError({ message: `Could not encode the cached ${subject}.`, cause })

// The cache is advisory, so a failed write or invalidation only warns.
const advisoryWriteFailure = (error: ContextCacheError): Effect.Effect<void> =>
  Console.error(`warning: ${error.message} The command continues without the cache.`)

const advisoryInvalidateFailure = (error: ContextCacheError): Effect.Effect<void> =>
  Console.error(
    `warning: ${error.message} The cache may still serve the old key until the next successful read or refresh.`,
  )

const decodeTeam = (detail: string): Option.Option<TeamDetail> =>
  Schema.decodeOption(TeamDetailJson)(detail)

const decodeViewer = (viewer: string): Option.Option<Viewer> =>
  Schema.decodeOption(ViewerJson)(viewer)

const freshnessWindow = (fetchedAt: SQLiteColumn, now: number) =>
  and(gte(fetchedAt, now - contextCacheTtlMillis), lte(fetchedAt, now))

const cacheKeyParts = (
  credential: AuthCredential,
): { readonly profile: string; readonly keyHash: string } => ({
  profile: Option.getOrElse(credential.profile, () => "env"),
  keyHash: createHash("sha256").update(Redacted.value(credential.key)).digest("hex"),
})

type ContextCacheShape = {
  readonly readTeam: (
    teamId: string,
    credential: AuthCredential,
    now: number,
  ) => Effect.Effect<Option.Option<CachedTeamDetail>, ContextCacheError>
  readonly writeTeam: (
    teamId: string,
    credential: AuthCredential,
    detail: TeamDetail,
    fetchedAt: number,
  ) => Effect.Effect<void>
  readonly invalidateTeam: (teamId: string, credential: AuthCredential) => Effect.Effect<void>
  readonly readViewer: (
    credential: AuthCredential,
    now: number,
  ) => Effect.Effect<Option.Option<CachedViewer>, ContextCacheError>
  readonly writeViewer: (
    credential: AuthCredential,
    viewer: Viewer,
    fetchedAt: number,
  ) => Effect.Effect<void>
}

class ContextCache extends Context.Service<ContextCache, ContextCacheShape>()(
  "rata-cli/local/context-cache/ContextCache",
) {}

const layer = Layer.effect(
  ContextCache,
  Effect.gen(function* contextCacheLayer() {
    const database = yield* Database
    const openedDatabase = database.open.pipe(
      Effect.mapError((cause) => new ContextCacheError({ message: cause.message, cause })),
    )

    const readTeam = Effect.fn("ContextCache.readTeam")(function* readStoredTeam(
      teamId: string,
      credential: AuthCredential,
      now: number,
    ) {
      const { profile, keyHash } = cacheKeyParts(credential)
      const opened = yield* openedDatabase
      const rows = yield* opened.drizzle
        .select()
        .from(contextCache)
        .where(
          and(
            eq(contextCache.profile, profile),
            eq(contextCache.teamId, teamId),
            eq(contextCache.keyHash, keyHash),
            freshnessWindow(contextCache.fetchedAt, now),
          ),
        )
        .all()
        .pipe(Effect.mapError(describeQueryFailure("read")))
      const row = rows[0]
      if (row === undefined) {
        return Option.none<CachedTeamDetail>()
      }
      const detail = decodeTeam(row.detail)
      if (Option.isNone(detail)) {
        return Option.none<CachedTeamDetail>()
      }
      if (!isUuid(detail.value.id) || detail.value.id !== row.teamId) {
        return Option.none<CachedTeamDetail>()
      }
      return Option.some({ detail: detail.value, fetchedAt: row.fetchedAt })
    })

    const writeTeam = Effect.fn("ContextCache.writeTeam")(
      function* writeStoredTeam(
        teamId: string,
        credential: AuthCredential,
        detail: TeamDetail,
        fetchedAt: number,
      ) {
        const { profile, keyHash } = cacheKeyParts(credential)
        const encoded = yield* Schema.encodeEffect(TeamDetailJson)(detail).pipe(
          Effect.mapError(describeEncodeFailure("team")),
        )
        const columns = { keyHash, detail: encoded, fetchedAt }
        const opened = yield* openedDatabase
        yield* opened.drizzle
          .insert(contextCache)
          .values({ profile, teamId, ...columns })
          .onConflictDoUpdate({
            target: [contextCache.profile, contextCache.teamId, contextCache.keyHash],
            set: columns,
          })
          .run()
          .pipe(Effect.mapError(describeQueryFailure("write")))
      },
      Effect.catchTag("ContextCacheError", advisoryWriteFailure),
    )

    const invalidateTeam = Effect.fn("ContextCache.invalidateTeam")(
      function* invalidateStoredTeam(teamId: string, credential: AuthCredential) {
        const { profile, keyHash } = cacheKeyParts(credential)
        const opened = yield* openedDatabase
        yield* opened.drizzle
          .delete(contextCache)
          .where(
            and(
              eq(contextCache.profile, profile),
              eq(contextCache.teamId, teamId),
              eq(contextCache.keyHash, keyHash),
            ),
          )
          .run()
          .pipe(Effect.mapError(describeQueryFailure("invalidate")))
      },
      Effect.catchTag("ContextCacheError", advisoryInvalidateFailure),
    )

    const readViewer = Effect.fn("ContextCache.readViewer")(function* readStoredViewer(
      credential: AuthCredential,
      now: number,
    ) {
      const { profile, keyHash } = cacheKeyParts(credential)
      const opened = yield* openedDatabase
      const rows = yield* opened.drizzle
        .select()
        .from(viewerCache)
        .where(
          and(
            eq(viewerCache.profile, profile),
            eq(viewerCache.keyHash, keyHash),
            freshnessWindow(viewerCache.fetchedAt, now),
          ),
        )
        .all()
        .pipe(Effect.mapError(describeQueryFailure("read")))
      const row = rows[0]
      if (row === undefined) {
        return Option.none<CachedViewer>()
      }
      const viewer = decodeViewer(row.viewer)
      if (Option.isNone(viewer)) {
        return Option.none<CachedViewer>()
      }
      return Option.some({ viewer: viewer.value, fetchedAt: row.fetchedAt })
    })

    const writeViewer = Effect.fn("ContextCache.writeViewer")(
      function* writeStoredViewer(credential: AuthCredential, viewer: Viewer, fetchedAt: number) {
        const { profile, keyHash } = cacheKeyParts(credential)
        const encoded = yield* Schema.encodeEffect(ViewerJson)(viewer).pipe(
          Effect.mapError(describeEncodeFailure("viewer")),
        )
        const opened = yield* openedDatabase
        yield* opened.drizzle
          .insert(viewerCache)
          .values({ profile, keyHash, viewer: encoded, fetchedAt })
          .onConflictDoUpdate({
            target: [viewerCache.profile, viewerCache.keyHash],
            set: { viewer: encoded, fetchedAt },
          })
          .run()
          .pipe(Effect.mapError(describeQueryFailure("write")))
      },
      Effect.catchTag("ContextCacheError", advisoryWriteFailure),
    )

    return ContextCache.of({ invalidateTeam, readTeam, readViewer, writeTeam, writeViewer })
  }),
)

export {
  type CachedTeamDetail,
  type CachedViewer,
  ContextCache,
  ContextCacheError,
  contextCacheTtlMillis,
  layer,
}
