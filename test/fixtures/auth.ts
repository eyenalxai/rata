import type { ProfileSeed, RepositorySeed } from "@test/fixtures/database"

import { runTest } from "@test/app"
import { Array as Arr, Effect, Redacted } from "effect"

import type { Database } from "@/db/database"

import { Auth } from "@/config/auth"

type AuthHarness = {
  readonly env: Readonly<Record<string, string>>
  readonly profiles: readonly ProfileSeed[]
  readonly repositories: readonly RepositorySeed[]
}

const makeAuthHarness = (overrides: Partial<AuthHarness> = {}): AuthHarness => ({
  env: { HOME: "/home/test" },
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
      env: harness.env,
      profiles: harness.profiles,
      repositories: harness.repositories,
    },
    use,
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

export { makeAuthHarness, readProfiles, runRequire, runResolve, runWithAuth }
