import type { ProfileSeed, RepositorySeed } from "@test/fixtures/database"

import { runTest } from "@test/app"
import { Array as Arr, Effect, Record as Rec, Redacted } from "effect"

import type { Database } from "@/db/database"

import { Auth } from "@/config/auth"

const authPath = "/home/test/.config/rata/auth.json"

const profileFile = (workspaces: Record<string, string>, defaultName?: string): string => {
  const stored = Rec.map(workspaces, (apiKey) => ({ apiKey }))
  return JSON.stringify(
    defaultName === undefined
      ? { workspaces: stored }
      : { default: defaultName, workspaces: stored },
  )
}

type AuthHarness = {
  readonly env: Readonly<Record<string, string>>
  readonly files: Map<string, string>
  readonly lines: string[]
  readonly profiles: readonly ProfileSeed[]
  readonly repositories: readonly RepositorySeed[]
}

const makeAuthHarness = (overrides: Partial<AuthHarness> = {}): AuthHarness => ({
  env: { HOME: "/home/test" },
  files: new Map(),
  lines: [],
  profiles: [],
  repositories: [],
  ...overrides,
})

const runWithAuth = <A, E>(
  harness: AuthHarness,
  use: Effect.Effect<A, E, Auth | Database>,
): Promise<A> =>
  runTest(
    {
      files: { directories: [], files: harness.files },
      env: harness.env,
      profiles: harness.profiles,
      repositories: harness.repositories,
    },
    use,
    { lines: harness.lines },
  )

const runResolve = (harness: AuthHarness) =>
  runWithAuth(
    harness,
    Effect.gen(function* resolveAuth() {
      const auth = yield* Auth
      return yield* auth.resolve
    }),
  )

const runRequire = (harness: AuthHarness) =>
  runWithAuth(
    harness,
    Effect.gen(function* requireAuth() {
      const auth = yield* Auth
      return yield* auth.require
    }).pipe(Effect.flip),
  )

const readProfiles = Effect.gen(function* readAuthProfiles() {
  const auth = yield* Auth
  const stored = yield* auth.profiles
  return Arr.map(stored, (profile) => ({
    name: profile.name,
    apiKey: Redacted.value(profile.apiKey),
    isDefault: profile.isDefault,
  }))
})

export { authPath, makeAuthHarness, profileFile, readProfiles, runRequire, runResolve, runWithAuth }
