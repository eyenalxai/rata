import type { EmptyRelations } from "drizzle-orm"
import type { EffectSQLiteBunTransaction } from "drizzle-orm/effect-sqlite-bun"

import { eq } from "drizzle-orm"
import { Context, Effect, Layer, Option, Schema } from "effect"

import type { RepositoryLocation } from "@/config/repo-identity"
import type { LinkExpectation, RepoConfig } from "@/config/repo/model"
import type { DefaultsPatch, LinkPatch } from "@/config/repo/patch"

import { RepositoryIdentity } from "@/config/repo-identity"
import { describeQueryFailure, RepoConfigError } from "@/config/repo/error"
import { makePatches } from "@/config/repo/patch"
import { decodeConfig, findRowIn } from "@/config/repo/row"
import { Database } from "@/db/database"
import { repositories } from "@/db/schema"

const currentDirectory: Effect.Effect<string> = Effect.sync(() => process.cwd())

type RepoConfigShape = {
  readonly read: (directory: string) => Effect.Effect<Option.Option<RepoConfig>, RepoConfigError>
  readonly remove: (directory: string) => Effect.Effect<boolean, RepoConfigError>
  readonly patchDefaults: (
    directory: string,
    patch: DefaultsPatch,
  ) => Effect.Effect<RepoConfig, RepoConfigError>
  readonly patchLinkedDefaults: (
    directory: string,
    patch: DefaultsPatch,
    expect: LinkExpectation,
  ) => Effect.Effect<RepoConfig, RepoConfigError>
  readonly patchLink: (
    directory: string,
    patch: LinkPatch,
    expect: LinkExpectation | null,
  ) => Effect.Effect<RepoConfig, RepoConfigError>
}

class RepoConfigService extends Context.Service<RepoConfigService, RepoConfigShape>()(
  "rata-cli/config/repo/RepoConfigService",
) {}

const layer = Layer.effect(
  RepoConfigService,
  Effect.gen(function* repoConfigLayer() {
    const database = yield* Database
    const openedDatabase = database.open.pipe(
      Effect.mapError(
        (cause) => new RepoConfigError({ code: "internal", message: cause.message, cause }),
      ),
    )
    const identity = yield* RepositoryIdentity

    const locate = (directory: string) =>
      identity
        .locate(directory)
        .pipe(
          Effect.mapError(
            (error) =>
              new RepoConfigError({ code: "internal", message: error.message, cause: error }),
          ),
        )

    const findRow = (location: RepositoryLocation) =>
      Effect.flatMap(openedDatabase, (opened) => findRowIn(opened.drizzle, location))

    const transaction = <A>(
      action: string,
      run: (tx: EffectSQLiteBunTransaction<EmptyRelations>) => Effect.Effect<A, RepoConfigError>,
    ): Effect.Effect<A, RepoConfigError> =>
      Effect.flatMap(openedDatabase, (opened) =>
        opened.drizzle
          .transaction(run)
          .pipe(
            Effect.mapError((cause) =>
              Schema.is(RepoConfigError)(cause) ? cause : describeQueryFailure(action)(cause),
            ),
          ),
      )

    const read = Effect.fn("RepoConfig.read")(function* readConfig(directory: string) {
      const location = yield* locate(directory)
      const row = yield* findRow(location)
      if (Option.isNone(row)) {
        return Option.none<RepoConfig>()
      }
      const config = yield* decodeConfig(row.value)
      return Option.some(config)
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

    const { patchDefaults, patchLinkedDefaults, patchLink } = makePatches({
      locate,
      transaction,
    })

    return RepoConfigService.of({
      patchDefaults,
      patchLinkedDefaults,
      patchLink,
      read,
      remove,
    })
  }),
)

export {
  currentDirectory,
  type DefaultsPatch,
  layer,
  type LinkExpectation,
  type LinkPatch,
  RepoConfigError,
  RepoConfigService,
}
