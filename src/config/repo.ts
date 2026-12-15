import { eq, inArray } from "drizzle-orm"
import { Context, Effect, Layer, Option, Result, Schema } from "effect"

import type { RepositoryLocation } from "@/config/repo-identity"
import type { RepoConfig } from "@/config/repo/model"
import type { TeamId } from "@/domain/id"

import { firstStoredKey, RepositoryIdentity } from "@/config/repo-identity"
import { DefaultLabelsJson, decodeStoredRepository } from "@/config/repo/decode"
import { Database } from "@/db/database"
import { repositories } from "@/db/schema"
import { isUuid } from "@/domain/id"
import { storedPriority } from "@/domain/priority"

class RepoConfigError extends Schema.TaggedError<RepoConfigError>()("RepoConfigError", {
  code: Schema.tag("internal"),
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

const describeQueryFailure =
  (action: string) =>
  (cause: unknown): RepoConfigError =>
    new RepoConfigError({ message: `Could not ${action} the repository config.`, cause })

const currentDirectory: Effect.Effect<string> = Effect.sync(() => process.cwd())

type RepoConfigShape = {
  readonly read: (directory: string) => Effect.Effect<Option.Option<RepoConfig>, RepoConfigError>
  readonly write: (directory: string, config: RepoConfig) => Effect.Effect<void, RepoConfigError>
  readonly remove: (directory: string) => Effect.Effect<boolean, RepoConfigError>
  readonly repairTeamId: (
    directory: string,
    teamId: TeamId,
  ) => Effect.Effect<boolean, RepoConfigError>
}

class RepoConfigService extends Context.Service<RepoConfigService, RepoConfigShape>()(
  "rata-cli/config/repo/RepoConfigService",
) {
  static readonly layer = Layer.effect(
    RepoConfigService,
    Effect.gen(function* repoConfigLayer() {
      const database = yield* Database
      const openedDatabase = database.open.pipe(
        Effect.mapError((cause) => new RepoConfigError({ message: cause.message, cause })),
      )
      const identity = yield* RepositoryIdentity

      const locate = (directory: string) =>
        identity
          .locate(directory)
          .pipe(
            Effect.mapError(
              (error) => new RepoConfigError({ message: error.message, cause: error }),
            ),
          )

      const findRow = Effect.fn("RepoConfig.findRow")(function* findStoredRow(
        location: RepositoryLocation,
      ) {
        const opened = yield* openedDatabase
        const rows = yield* opened.drizzle
          .select()
          .from(repositories)
          .where(inArray(repositories.key, location.lookup))
          .all()
          .pipe(Effect.mapError(describeQueryFailure("read")))
        const stored = new Set(rows.map((row) => row.key))
        const key = firstStoredKey(location, stored)
        return Option.flatMap(key, (value) =>
          Option.fromUndefinedOr(rows.find((row) => row.key === value)),
        )
      })

      const upsert = Effect.fn("RepoConfig.upsert")(function* upsertRow(
        key: string,
        config: RepoConfig,
      ) {
        const defaultLabels =
          config.defaultLabels === undefined || config.defaultLabels.length === 0
            ? null
            : yield* Schema.encodeEffect(DefaultLabelsJson)(config.defaultLabels).pipe(
                Effect.mapError(
                  (cause) =>
                    new RepoConfigError({
                      message: "Could not store the default labels of the repository config.",
                      cause,
                    }),
                ),
              )
        const columns = {
          team: config.team ?? null,
          teamId: config.teamId ?? null,
          project: config.project ?? null,
          workspace: config.workspace ?? null,
          defaultAssignee: config.defaultAssignee ?? null,
          defaultLabels,
          defaultPriority:
            config.defaultPriority === undefined ? null : storedPriority(config.defaultPriority),
        }
        const opened = yield* openedDatabase
        yield* opened.drizzle
          .insert(repositories)
          .values({ key, ...columns })
          .onConflictDoUpdate({ target: repositories.key, set: columns })
          .run()
          .pipe(Effect.mapError(describeQueryFailure("write")))
      })

      const read = Effect.fn("RepoConfig.read")(function* readConfig(directory: string) {
        const location = yield* locate(directory)
        const row = yield* findRow(location)
        if (Option.isNone(row)) {
          return Option.none<RepoConfig>()
        }
        const config = decodeStoredRepository(row.value)
        if (Result.isFailure(config)) {
          return yield* new RepoConfigError({
            message: config.failure.message,
            cause: config.failure.cause,
          })
        }
        return Option.some(config.success)
      })

      const write = Effect.fn("RepoConfig.write")(function* writeConfig(
        directory: string,
        config: RepoConfig,
      ) {
        const location = yield* locate(directory)
        yield* upsert(location.key, config)
      })

      const remove = Effect.fn("RepoConfig.remove")(function* removeConfig(directory: string) {
        const location = yield* locate(directory)
        const row = yield* findRow(location)
        if (Option.isNone(row)) {
          return false
        }
        const opened = yield* openedDatabase
        yield* opened.drizzle
          .delete(repositories)
          .where(eq(repositories.key, row.value.key))
          .run()
          .pipe(Effect.mapError(describeQueryFailure("remove")))
        return true
      })

      const repairTeamId = Effect.fn("RepoConfig.repairTeamId")(function* repairStoredTeamId(
        directory: string,
        value: TeamId,
      ) {
        if (!isUuid(value)) {
          return yield* new RepoConfigError({
            message: `The stored team id ${value} is not a UUID.`,
          })
        }
        const location = yield* locate(directory)
        const row = yield* findRow(location)
        if (Option.isNone(row) || row.value.teamId === value) {
          return false
        }
        const opened = yield* openedDatabase
        yield* opened.drizzle
          .update(repositories)
          .set({ teamId: value })
          .where(eq(repositories.key, row.value.key))
          .run()
          .pipe(Effect.mapError(describeQueryFailure("repair")))
        return true
      })

      return RepoConfigService.of({ read, remove, repairTeamId, write })
    }),
  )
}

export { currentDirectory, RepoConfigError, RepoConfigService }
