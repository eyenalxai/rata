import { SqliteClient } from "@effect/sql-sqlite-bun"
import { makeWithDefaults } from "drizzle-orm/effect-sqlite-bun"
import { migrate } from "drizzle-orm/effect-sqlite-bun/migrator"
import { Effect, Layer } from "effect"
import path from "node:path"

import { Database } from "@/db/database"
import { profiles, repositories } from "@/db/schema"

type RepositorySeed = {
  readonly key: string
  readonly team?: string | undefined
  readonly teamId?: string | undefined
  readonly project?: string | undefined
  readonly workspace?: string | undefined
  readonly defaultAssignee?: string | undefined
  readonly defaultLabels?: readonly string[] | undefined
  readonly defaultPriority?: number | undefined
}

type ProfileSeed = {
  readonly name: string
  readonly apiKey: string
  readonly isDefault?: boolean | undefined
}

const migrationsFolder = path.resolve(import.meta.dir, "../../drizzle")

const seededDatabaseLayer = (
  seed: readonly RepositorySeed[] = [],
  profileSeed: readonly ProfileSeed[] = [],
) =>
  Layer.effect(
    Database,
    Effect.gen(function* openTestDatabase() {
      const drizzle = yield* makeWithDefaults()
      yield* migrate(drizzle, { migrationsFolder })
      yield* Effect.forEach(
        seed,
        (row) =>
          drizzle
            .insert(repositories)
            .values({
              key: row.key,
              team: row.team ?? null,
              teamId: row.teamId ?? null,
              project: row.project ?? null,
              workspace: row.workspace ?? null,
              defaultAssignee: row.defaultAssignee ?? null,
              defaultLabels:
                row.defaultLabels === undefined || row.defaultLabels.length === 0
                  ? null
                  : JSON.stringify(row.defaultLabels),
              defaultPriority: row.defaultPriority ?? null,
            })
            .run(),
        { concurrency: 1 },
      )
      yield* Effect.forEach(
        profileSeed,
        (profile) =>
          drizzle
            .insert(profiles)
            .values({
              name: profile.name,
              apiKey: profile.apiKey,
              isDefault: profile.isDefault === true ? 1 : 0,
            })
            .run(),
        { concurrency: 1 },
      )
      return Database.of({ open: Effect.succeed({ drizzle, file: ":memory:" }) })
    }),
  ).pipe(Layer.provide(SqliteClient.layer({ filename: ":memory:" })), Layer.orDie)

export { type ProfileSeed, type RepositorySeed, seededDatabaseLayer }
