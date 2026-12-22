import type { EffectSQLiteBunDatabase } from "drizzle-orm/effect-sqlite-bun"

import { inArray } from "drizzle-orm"
import { Array as Arr, Effect, Option, Result } from "effect"

import type { RepositoryLocation } from "@/config/repo-identity"
import type { RepoConfig } from "@/config/repo/model"
import type { JsonObject } from "@/domain/json"

import { firstStoredKey } from "@/config/repo-identity"
import { decodeStoredRepository } from "@/config/repo/decode"
import { describeQueryFailure, RepoConfigError } from "@/config/repo/error"
import { repositories } from "@/db/schema"

const decodeConfig = (row: JsonObject): Effect.Effect<RepoConfig, RepoConfigError> => {
  const decoded = decodeStoredRepository(row)
  if (Result.isFailure(decoded)) {
    return Effect.fail(
      new RepoConfigError({
        code: "internal",
        message: decoded.failure.message,
        cause: decoded.failure.cause,
      }),
    )
  }
  return Effect.succeed(decoded.success)
}

const findRowIn = Effect.fn("RepoConfig.findRow")(function* findStoredRow(
  db: Pick<EffectSQLiteBunDatabase, "select">,
  location: RepositoryLocation,
) {
  const rows = yield* db
    .select()
    .from(repositories)
    .where(inArray(repositories.key, location.lookup))
    .all()
    .pipe(Effect.mapError(describeQueryFailure("read")))
  const stored = new Set(Arr.map(rows, (row) => row.key))
  const key = firstStoredKey(location, stored)
  return Option.flatMap(key, (value) => Arr.findFirst(rows, (row) => row.key === value))
})

export { decodeConfig, findRowIn }
