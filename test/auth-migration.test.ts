import { SqliteClient } from "@effect/sql-sqlite-bun"
import { testApp } from "@test/app"
import { describe, expect, test } from "bun:test"
import { makeWithDefaults } from "drizzle-orm/effect-sqlite-bun"
import { migrate } from "drizzle-orm/effect-sqlite-bun/migrator"
import { Array as Arr, Effect, Layer, Option } from "effect"
import { cp, mkdir, mkdtemp, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

import { Auth } from "@/config/auth"
import { Database } from "@/db/database"
import { profiles } from "@/db/schema"

const defaultProfileMigrations = "2026112812"
const migrationsFolder = path.resolve(import.meta.dir, "../drizzle")

const copyOldMigrations = async (root: string): Promise<string> => {
  const oldFolder = path.join(root, "old")
  await mkdir(oldFolder)
  const oldMigrations = Arr.filter(
    await readdir(migrationsFolder),
    (entry) => entry < defaultProfileMigrations,
  )
  await Promise.all(
    Arr.map(oldMigrations, (entry) =>
      cp(path.join(migrationsFolder, entry), path.join(oldFolder, entry), { recursive: true }),
    ),
  )
  return oldFolder
}

describe("Default profile migration", () => {
  test("keeps one default when the old database held two", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "rata-default-migration-"))
    try {
      const oldFolder = await copyOldMigrations(root)
      const rows = await Effect.gen(function* upgradeDefaults() {
        const drizzle = yield* makeWithDefaults()
        yield* migrate(drizzle, { migrationsFolder: oldFolder })
        yield* drizzle
          .insert(profiles)
          .values([
            { name: "alpha", apiKey: "alpha-key", isDefault: 1 },
            { name: "work", apiKey: "work-key", isDefault: 1 },
          ])
          .run()
        yield* migrate(drizzle, { migrationsFolder })
        return yield* drizzle.select().from(profiles).orderBy(profiles.name).all()
      }).pipe(Effect.provide(SqliteClient.layer({ filename: ":memory:" })), Effect.runPromise)

      expect(rows).toEqual([
        { name: "alpha", apiKey: "alpha-key", isDefault: 1 },
        { name: "work", apiKey: "work-key", isDefault: 0 },
      ])
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("promotes the first profile when the old database held no default", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "rata-default-migration-"))
    try {
      const oldFolder = await copyOldMigrations(root)
      const outcome = await Effect.gen(function* upgradeNoDefault() {
        const drizzle = yield* makeWithDefaults()
        yield* migrate(drizzle, { migrationsFolder: oldFolder })
        yield* drizzle
          .insert(profiles)
          .values([
            { name: "alpha", apiKey: "alpha-key" },
            { name: "work", apiKey: "work-key" },
          ])
          .run()
        yield* migrate(drizzle, { migrationsFolder })
        const afterMigration = yield* drizzle.select().from(profiles).orderBy(profiles.name).all()
        const database = Layer.succeed(
          Database,
          Database.of({ open: Effect.succeed({ drizzle, file: ":memory:" }) }),
        )
        const logout = yield* Effect.gen(function* logoutAfterMigration() {
          const service = yield* Auth
          const first = yield* service.logout(Option.none())
          const second = yield* service.logout(Option.none())
          const resolved = yield* service.resolve
          return { first, second, resolved }
        }).pipe(Effect.provide(testApp({ database, env: { HOME: "/home/test" } })))
        return { afterMigration, logout }
      }).pipe(Effect.provide(SqliteClient.layer({ filename: ":memory:" })), Effect.runPromise)

      expect(outcome.afterMigration).toEqual([
        { name: "alpha", apiKey: "alpha-key", isDefault: 1 },
        { name: "work", apiKey: "work-key", isDefault: 0 },
      ])
      expect(outcome.logout.first).toEqual({
        removed: Option.some("alpha"),
        defaultProfile: Option.some("work"),
        remaining: 1,
      })
      expect(outcome.logout.second).toEqual({
        removed: Option.some("work"),
        defaultProfile: Option.none(),
        remaining: 0,
      })
      expect(Option.isNone(outcome.logout.resolved)).toBe(true)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
