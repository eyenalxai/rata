import { Array as Arr, Config, Context, Effect, Layer, Option, Redacted, Schema } from "effect"

import type { LogoutResult } from "@/config/auth/profiles"

import { AuthStoreError } from "@/config/auth/error"
import { removeProfile, selectDefaultProfile, storeProfile } from "@/config/auth/profiles"
import { currentDirectory, RepoConfigService } from "@/config/repo"
import { Database, DatabaseError } from "@/db/database"
import { profiles } from "@/db/schema"

type KeySource = "env" | "repo" | "default"

type AuthCredential = {
  readonly key: Redacted.Redacted
  readonly profile: Option.Option<string>
}

type ResolvedAuth = AuthCredential & {
  readonly source: "env" | "profile"
  readonly keySource: KeySource
}

type StoredProfile = {
  readonly name: string
  readonly apiKey: Redacted.Redacted
  readonly isDefault: boolean
}

type AuthShape = {
  readonly resolve: Effect.Effect<Option.Option<ResolvedAuth>, AuthStoreError | DatabaseError>
  readonly require: Effect.Effect<ResolvedAuth, AuthStoreError | DatabaseError>
  readonly envKey: Effect.Effect<Option.Option<Redacted.Redacted>, AuthStoreError | DatabaseError>
  readonly login: (
    apiKey: string,
    workspace: string,
  ) => Effect.Effect<void, AuthStoreError | DatabaseError>
  readonly logout: (
    workspace: Option.Option<string>,
  ) => Effect.Effect<LogoutResult, AuthStoreError | DatabaseError>
  readonly use: (workspace: string) => Effect.Effect<void, AuthStoreError | DatabaseError>
  readonly profiles: Effect.Effect<readonly StoredProfile[], AuthStoreError | DatabaseError>
  readonly storePath: Effect.Effect<string, AuthStoreError | DatabaseError>
}

const describeQueryFailure =
  (action: string) =>
  (cause: unknown): AuthStoreError =>
    new AuthStoreError({ message: `Could not ${action} the stored profiles.`, cause })

const noWorkspace = (workspace: string): AuthStoreError =>
  new AuthStoreError({
    message: `No workspace named "${workspace}" in the stored profiles. Run \`rata admin auth login --workspace ${workspace} --with-token\` to add it.`,
  })

const readEnvKey = Config.Redacted("LINEAR_API_KEY").pipe(
  Config.option,
  Effect.mapError(() => new AuthStoreError({ message: "Could not read LINEAR_API_KEY." })),
)

class Auth extends Context.Service<Auth, AuthShape>()("rata-cli/config/auth") {}

const layer = Layer.effect(
  Auth,
  Effect.gen(function* authLayer() {
    const database = yield* Database
    const repoConfig = yield* RepoConfigService

    const openedDatabase = database.open

    const storePath = openedDatabase.pipe(
      Effect.map((opened) => opened.file),
      Effect.withSpan("Auth.storePath"),
    )

    const readRows = Effect.fn("Auth.readRows")(function* readStoredRows() {
      const opened = yield* openedDatabase
      return yield* opened.drizzle
        .select()
        .from(profiles)
        .orderBy(profiles.name)
        .all()
        .pipe(Effect.mapError(describeQueryFailure("read")))
    })

    const envKey = readEnvKey.pipe(Effect.withSpan("Auth.envKey"))

    const resolveAuth = Effect.fn("Auth.resolve")(function* resolveAuth() {
      const env = yield* readEnvKey
      if (Option.isSome(env)) {
        return Option.some({
          key: env.value,
          source: "env" as const,
          keySource: "env" as const,
          profile: Option.none<string>(),
        })
      }
      const directory = yield* currentDirectory
      const configResult = yield* repoConfig
        .read(directory)
        .pipe(
          Effect.catchTag(
            "RepoConfigError",
            (error): Effect.Effect<never, AuthStoreError | DatabaseError> =>
              Schema.is(DatabaseError)(error.cause)
                ? Effect.fail(error.cause)
                : Effect.fail(new AuthStoreError({ message: error.message, cause: error.cause })),
          ),
        )
      const requested = Option.flatMap(configResult, (config) =>
        Option.fromUndefinedOr(config.workspace),
      )
      const stored = yield* readRows()
      if (Option.isSome(requested)) {
        const name = requested.value
        const profile = Option.getOrUndefined(Arr.findFirst(stored, (row) => row.name === name))
        if (profile === undefined) {
          return yield* noWorkspace(name)
        }
        return Option.some({
          key: Redacted.make(profile.apiKey),
          source: "profile" as const,
          keySource: "repo" as const,
          profile: Option.some(name),
        })
      }
      const defaultProfile = Option.getOrUndefined(
        Arr.findFirst(stored, (row) => row.isDefault === 1),
      )
      if (defaultProfile === undefined) {
        if (stored.length > 0) {
          return yield* new AuthStoreError({
            message: "No default workspace. Run `rata admin workspace use <name>`.",
          })
        }
        return Option.none<ResolvedAuth>()
      }
      return Option.some({
        key: Redacted.make(defaultProfile.apiKey),
        source: "profile" as const,
        keySource: "default" as const,
        profile: Option.some(defaultProfile.name),
      })
    })

    const resolve = resolveAuth()

    const requireAuth = Effect.fn("Auth.require")(function* requireAuth() {
      const resolved = yield* resolve
      if (Option.isNone(resolved)) {
        return yield* new AuthStoreError({
          message:
            "Not authenticated. Run `rata admin auth login --with-token`, or set LINEAR_API_KEY.",
        })
      }
      return resolved.value
    })

    const require = requireAuth()

    const login = Effect.fn("Auth.login")(function* loginWithToken(
      apiKey: string,
      workspace: string,
    ) {
      const opened = yield* openedDatabase
      yield* storeProfile(opened, apiKey, workspace).pipe(
        Effect.mapError(describeQueryFailure("write")),
      )
    })

    const logout = Effect.fn("Auth.logout")(function* logoutStoredKey(
      workspace: Option.Option<string>,
    ) {
      const opened = yield* openedDatabase
      return yield* removeProfile(opened, workspace).pipe(
        Effect.mapError(describeQueryFailure("remove")),
      )
    })

    const use = Effect.fn("Auth.use")(function* useWorkspace(workspace: string) {
      const opened = yield* openedDatabase
      const selected = yield* selectDefaultProfile(opened, workspace).pipe(
        Effect.mapError(describeQueryFailure("write")),
      )
      if (!selected) {
        return yield* noWorkspace(workspace)
      }
      return yield* Effect.void
    })

    const profilesList: Effect.Effect<readonly StoredProfile[], AuthStoreError | DatabaseError> =
      Effect.gen(function* listStoredProfiles() {
        const stored = yield* readRows()
        return Arr.map(stored, (row) => ({
          name: row.name,
          apiKey: Redacted.make(row.apiKey),
          isDefault: row.isDefault === 1,
        }))
      }).pipe(Effect.withSpan("Auth.profiles"))

    return Auth.of({
      envKey,
      login,
      logout,
      profiles: profilesList,
      require,
      resolve,
      storePath,
      use,
    })
  }),
)

export { Auth, type AuthCredential, type KeySource, layer, type ResolvedAuth, type StoredProfile }
