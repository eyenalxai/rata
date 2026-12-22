import type { EmptyRelations } from "drizzle-orm"
import type { EffectSQLiteBunTransaction } from "drizzle-orm/effect-sqlite-bun"

import { eq } from "drizzle-orm"
import { Effect, Option, Schema } from "effect"

import type { RepositoryLocation } from "@/config/repo-identity"
import type { LinkExpectation, RepoConfig } from "@/config/repo/model"
import type { TeamId } from "@/domain/id"
import type { Priority } from "@/domain/priority"

import { DefaultLabelsJson } from "@/config/repo/decode"
import { conflictFailure, describeQueryFailure, RepoConfigError } from "@/config/repo/error"
import { decodeConfig, findRowIn } from "@/config/repo/row"
import { repositories } from "@/db/schema"
import { storedPriority } from "@/domain/priority"

type DefaultsPatch = {
  readonly defaultAssignee?: string | null
  readonly defaultLabels?: readonly string[] | null
  readonly defaultPriority?: Priority | null
}

type LinkPatch = {
  readonly team: string
  readonly teamId: TeamId
  readonly project?: string
  readonly workspace?: string
}

type RepositoryUpdate = Partial<{
  team: string
  teamId: TeamId
  project: string | null
  workspace: string | null
  defaultAssignee: string | null
  defaultLabels: string | null
  defaultPriority: number | null
}>

type LinkRow = {
  readonly team: string | null
  readonly teamId: string | null
  readonly workspace: string | null
}

type PatchContext = {
  readonly locate: (directory: string) => Effect.Effect<RepositoryLocation, RepoConfigError>
  readonly transaction: <A>(
    action: string,
    run: (tx: EffectSQLiteBunTransaction<EmptyRelations>) => Effect.Effect<A, RepoConfigError>,
  ) => Effect.Effect<A, RepoConfigError>
}

const linkMatches = (row: Option.Option<LinkRow>, expect: LinkExpectation | null): boolean =>
  expect === null
    ? Option.isNone(row)
    : Option.isSome(row) &&
      row.value.team === expect.team &&
      row.value.teamId === expect.teamId &&
      row.value.workspace === expect.workspace

const updateRow = (
  tx: EffectSQLiteBunTransaction<EmptyRelations>,
  key: string,
  columns: RepositoryUpdate,
) =>
  tx
    .update(repositories)
    .set(columns)
    .where(eq(repositories.key, key))
    .run()
    .pipe(Effect.mapError(describeQueryFailure("write")))

const encodeDefaultsPatch = Effect.fn("RepoConfig.encodeDefaultsPatch")(
  function* encodeDefaultsPatchColumns(patch: DefaultsPatch) {
    const columns: RepositoryUpdate = {}
    if (patch.defaultAssignee !== undefined) {
      columns.defaultAssignee = patch.defaultAssignee
    }
    if (patch.defaultLabels !== undefined) {
      columns.defaultLabels =
        patch.defaultLabels === null || patch.defaultLabels.length === 0
          ? null
          : yield* Schema.encodeEffect(DefaultLabelsJson)(patch.defaultLabels).pipe(
              Effect.mapError(
                (cause) =>
                  new RepoConfigError({
                    code: "internal",
                    message: "Could not store the default labels of the repository config.",
                    cause,
                  }),
              ),
            )
    }
    if (patch.defaultPriority !== undefined) {
      columns.defaultPriority =
        patch.defaultPriority === null ? null : storedPriority(patch.defaultPriority)
    }
    return columns
  },
)

const makePatches = ({ locate, transaction }: PatchContext) => {
  const writeDefaults = (
    directory: string,
    patch: DefaultsPatch,
    expect: LinkExpectation | null,
  ): Effect.Effect<RepoConfig, RepoConfigError> =>
    Effect.gen(function* patchStoredDefaults() {
      const location = yield* locate(directory)
      const columns = yield* encodeDefaultsPatch(patch)
      const hasColumns =
        columns.defaultAssignee !== undefined ||
        columns.defaultLabels !== undefined ||
        columns.defaultPriority !== undefined
      return yield* transaction("write", (tx) =>
        Effect.gen(function* updateStoredDefaults() {
          const row = yield* findRowIn(tx, location)
          if (Option.isNone(row)) {
            return yield* conflictFailure(
              "The repository config changed while updating the defaults.",
            )
          }
          if (expect !== null && !linkMatches(row, expect)) {
            return yield* conflictFailure(
              "The linked team changed while updating the repository defaults.",
            )
          }
          if (hasColumns) {
            yield* updateRow(tx, row.value.key, columns)
          }
          return yield* decodeConfig({ ...row.value, ...columns })
        }),
      )
    })

  const patchDefaults = Effect.fn("RepoConfig.patchDefaults")(function* patchDefaultsConfig(
    directory: string,
    patch: DefaultsPatch,
  ) {
    return yield* writeDefaults(directory, patch, null)
  })

  const patchLinkedDefaults = Effect.fn("RepoConfig.patchLinkedDefaults")(
    function* patchLinkedDefaultsConfig(
      directory: string,
      patch: DefaultsPatch,
      expect: LinkExpectation,
    ) {
      return yield* writeDefaults(directory, patch, expect)
    },
  )

  const patchLink = Effect.fn("RepoConfig.patchLink")(function* patchLinkConfig(
    directory: string,
    patch: LinkPatch,
    expect: LinkExpectation | null,
  ) {
    const location = yield* locate(directory)
    return yield* transaction("write", (tx) =>
      Effect.gen(function* patchStoredLink() {
        const row = yield* findRowIn(tx, location)
        if (!linkMatches(row, expect)) {
          return yield* conflictFailure(
            "The linked team changed while updating the repository link.",
          )
        }
        const columns: RepositoryUpdate = {
          team: patch.team,
          teamId: patch.teamId,
          ...(patch.project === undefined ? null : { project: patch.project }),
          ...(patch.workspace === undefined ? null : { workspace: patch.workspace }),
        }
        if (Option.isNone(row)) {
          const inserted = {
            key: location.key,
            team: patch.team,
            teamId: patch.teamId,
            project: patch.project ?? null,
            workspace: patch.workspace ?? null,
            defaultAssignee: null,
            defaultLabels: null,
            defaultPriority: null,
          }
          yield* tx
            .insert(repositories)
            .values(inserted)
            .run()
            .pipe(Effect.mapError(describeQueryFailure("write")))
          return yield* decodeConfig(inserted)
        }
        yield* updateRow(tx, row.value.key, columns)
        return yield* decodeConfig({ ...row.value, ...columns })
      }),
    )
  })

  return { patchDefaults, patchLinkedDefaults, patchLink }
}

export { type DefaultsPatch, type LinkPatch, makePatches }
