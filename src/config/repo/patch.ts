import type { EmptyRelations } from "drizzle-orm"
import type { EffectSQLiteBunTransaction } from "drizzle-orm/effect-sqlite-bun"

import { eq } from "drizzle-orm"
import { Effect, Option, Schema } from "effect"

import type { RepositoryLocation } from "@/config/repo-identity"
import type { RepoConfig } from "@/config/repo/model"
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

type LinkExpectation = {
  readonly team: string | null
  readonly teamId: TeamId | null
  readonly workspace: string | null
} | null

type LinkedTeamExpectation = {
  readonly team: string
  readonly teamId: TeamId
  readonly workspace: string | null
}

type PatchContext = {
  readonly locate: (directory: string) => Effect.Effect<RepositoryLocation, RepoConfigError>
  readonly transaction: <A>(
    action: string,
    run: (tx: EffectSQLiteBunTransaction<EmptyRelations>) => Effect.Effect<A, RepoConfigError>,
  ) => Effect.Effect<A, RepoConfigError>
}

const encodeDefaultsPatch = Effect.fn("RepoConfig.encodeDefaultsPatch")(
  function* encodeDefaultsPatchColumns(patch: DefaultsPatch) {
    const columns: {
      defaultAssignee?: string | null
      defaultLabels?: string | null
      defaultPriority?: number | null
    } = {}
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
  const patchDefaults = Effect.fn("RepoConfig.patchDefaults")(function* patchDefaultsConfig(
    directory: string,
    patch: DefaultsPatch,
    expect?: LinkedTeamExpectation,
  ) {
    const location = yield* locate(directory)
    const columns = yield* encodeDefaultsPatch(patch)
    const hasColumns =
      columns.defaultAssignee !== undefined ||
      columns.defaultLabels !== undefined ||
      columns.defaultPriority !== undefined
    return yield* transaction("write", (tx) =>
      Effect.gen(function* patchStoredDefaults() {
        const row = yield* findRowIn(tx, location)
        if (
          expect !== undefined &&
          (Option.isNone(row) ||
            row.value.team !== expect.team ||
            row.value.teamId !== expect.teamId ||
            row.value.workspace !== expect.workspace)
        ) {
          return yield* conflictFailure(
            "The linked team changed while updating the repository defaults.",
          )
        }
        if (Option.isNone(row)) {
          return Option.none<RepoConfig>()
        }
        if (hasColumns) {
          yield* tx
            .update(repositories)
            .set(columns)
            .where(eq(repositories.key, row.value.key))
            .run()
            .pipe(Effect.mapError(describeQueryFailure("write")))
        }
        const config = yield* decodeConfig({ ...row.value, ...columns })
        return Option.some(config)
      }),
    )
  })

  const patchLink = Effect.fn("RepoConfig.patchLink")(function* patchLinkConfig(
    directory: string,
    patch: LinkPatch,
    expect: LinkExpectation,
  ) {
    const location = yield* locate(directory)
    return yield* transaction("write", (tx) =>
      Effect.gen(function* patchStoredLink() {
        const row = yield* findRowIn(tx, location)
        if (expect === null) {
          if (Option.isSome(row)) {
            return yield* conflictFailure(
              "The linked team changed while updating the repository link.",
            )
          }
        } else if (
          Option.isNone(row) ||
          row.value.team !== expect.team ||
          row.value.teamId !== expect.teamId ||
          row.value.workspace !== expect.workspace
        ) {
          return yield* conflictFailure(
            "The linked team changed while updating the repository link.",
          )
        }
        const columns = {
          team: patch.team,
          teamId: patch.teamId,
          ...(patch.project === undefined ? {} : { project: patch.project }),
          ...(patch.workspace === undefined ? {} : { workspace: patch.workspace }),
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
        yield* tx
          .update(repositories)
          .set(columns)
          .where(eq(repositories.key, row.value.key))
          .run()
          .pipe(Effect.mapError(describeQueryFailure("write")))
        return yield* decodeConfig({ ...row.value, ...columns })
      }),
    )
  })

  return { patchDefaults, patchLink }
}

export {
  type DefaultsPatch,
  type LinkExpectation,
  type LinkPatch,
  makePatches,
  type LinkedTeamExpectation,
}
