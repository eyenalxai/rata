import type { ProfileSeed, RepositorySeed } from "@test/fixtures/database"

import { runTest } from "@test/app"
import { Effect } from "effect"

import { Auth } from "@/config/auth"
import { Database } from "@/db/database"
import { profiles } from "@/db/schema"

const authPath = "/home/test/.config/rata/auth.json"

const profileFile = (workspaces: Record<string, string>, defaultName?: string): string => {
  const stored = Object.fromEntries(
    Object.entries(workspaces).map(([name, apiKey]) => [name, { apiKey }]),
  )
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

const storedProfiles = Effect.gen(function* readStoredProfiles() {
  const database = yield* Database
  const opened = yield* database.open
  return yield* opened.drizzle.select().from(profiles).orderBy(profiles.name).all()
})

export {
  authPath,
  makeAuthHarness,
  profileFile,
  runRequire,
  runResolve,
  runWithAuth,
  storedProfiles,
}
