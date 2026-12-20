import type { RepositorySeed } from "@test/fixtures/database"

import { runTest } from "@test/app"
import { makeFakeLinear } from "@test/fake-linear"
import { describe, expect, test } from "bun:test"
import { Effect, Option } from "effect"

import { currentDirectory, RepoConfigService } from "@/config/repo"
import { ContextResolver } from "@/context/resolve"
import { teamId } from "@/domain/id"

const team = {
  id: teamId("00000000-0000-0000-0000-000000000001"),
  key: "RAT",
  name: "Rata",
  timezone: "America/Los_Angeles",
}

const resolveWith = (repositories: readonly RepositorySeed[]) =>
  runTest(
    {
      http: makeFakeLinear({ teams: [team], labels: [] }).handler,
      repositories,
    },
    Effect.gen(function* resolveContext() {
      const resolver = yield* ContextResolver
      const repoConfig = yield* RepoConfigService
      const contract = yield* resolver.resolve({})
      const directory = yield* currentDirectory
      const stored = yield* repoConfig.read(directory)
      return { contract, stored }
    }),
  )

describe("canonical linked team state", () => {
  test("repairs a canonical stale key once and warns", async () => {
    const result = await resolveWith([
      { key: process.cwd(), team: "OLD", teamId: team.id, project: "rata" },
    ])

    expect(result.contract.team?.identity.id).toBe(team.id)
    expect(result.contract.warning).toBe(
      "The stored team key OLD is stale. Repaired the link to RAT.",
    )
    expect(result.stored).toEqual(Option.some({ team: "RAT", teamId: team.id, project: "rata" }))
  })

  test("repairs a canonical stale id and warns", async () => {
    const staleId = "11111111-1111-1111-1111-111111111111"
    const result = await resolveWith([{ key: process.cwd(), team: "RAT", teamId: staleId }])

    expect(result.contract.team?.identity.id).toBe(team.id)
    expect(result.contract.warning).toBe(
      `The stored team id ${staleId} is stale. Repaired the link to RAT.`,
    )
    expect(result.stored).toEqual(Option.some({ team: "RAT", teamId: team.id }))
  })

  test("rejects a legacy key-only link with a relink hint and keeps it unchanged", async () => {
    const result = await resolveWith([{ key: process.cwd(), team: "RAT" }])

    expect(result.contract.team).toBeNull()
    expect(result.contract.teamMissing).toBe(true)
    expect(result.contract.warning).toContain("rata admin link --team <key>")
    expect(result.stored).toEqual(Option.some({ team: "RAT" }))
  })

  test("rejects a legacy UUID-in-key link with a relink hint", async () => {
    const result = await resolveWith([{ key: process.cwd(), team: team.id }])

    expect(result.contract.team).toBeNull()
    expect(result.contract.teamMissing).toBe(true)
    expect(result.contract.warning).toContain("rata admin link --team <key>")
    expect(result.stored).toEqual(Option.some({ team: team.id }))
  })

  test("rejects a legacy team-name link with a relink hint", async () => {
    const result = await resolveWith([{ key: process.cwd(), team: "Rata" }])

    expect(result.contract.team).toBeNull()
    expect(result.contract.teamMissing).toBe(true)
    expect(result.contract.warning).toContain("rata admin link --team <key>")
    expect(result.stored).toEqual(Option.some({ team: "Rata" }))
  })

  test("rejects a team id without a key as a legacy link", async () => {
    const result = await resolveWith([{ key: process.cwd(), teamId: team.id }])

    expect(result.contract.team).toBeNull()
    expect(result.contract.teamMissing).toBe(true)
    expect(result.contract.warning).toContain("rata admin link --team <key>")
    expect(result.stored).toEqual(Option.some({ teamId: team.id }))
  })

  test("rejects a legacy key-only link through resolveTeam with a relink hint", async () => {
    const error = await runTest(
      {
        http: makeFakeLinear({ teams: [team], labels: [] }).handler,
        repositories: [{ key: process.cwd(), team: "RAT" }],
      },
      Effect.gen(function* resolveTeam() {
        const resolver = yield* ContextResolver
        return yield* Effect.flip(resolver.resolveTeam())
      }),
    )

    expect(error._tag).toBe("TeamNotFoundError")
    if (error._tag === "TeamNotFoundError") {
      expect(error.key).toBe("RAT")
      expect(error.message).toBe("No team with key RAT.")
    }
  })

  test("resolveTeam repairs a canonical stale link and prints the warning", async () => {
    const errors: string[] = []
    const result = await runTest(
      {
        http: makeFakeLinear({ teams: [team], labels: [] }).handler,
        repositories: [{ key: process.cwd(), team: "OLD", teamId: team.id }],
      },
      Effect.gen(function* resolveTeam() {
        const resolver = yield* ContextResolver
        const repoConfig = yield* RepoConfigService
        const resolved = yield* resolver.resolveTeam()
        const directory = yield* currentDirectory
        const stored = yield* repoConfig.read(directory)
        return { resolved, stored }
      }),
      { errors, lines: [] },
    )

    expect(result.resolved.team.id).toBe(team.id)
    expect(result.stored).toEqual(Option.some({ team: "RAT", teamId: team.id }))
    expect(errors).toEqual(["warning: The stored team key OLD is stale. Repaired the link to RAT."])
  })

  test("reports a missing canonical team by its stored key", async () => {
    const staleId = "11111111-1111-1111-1111-111111111111"
    const result = await resolveWith([{ key: process.cwd(), team: "GONE", teamId: staleId }])

    expect(result.contract.team).toBeNull()
    expect(result.contract.teamMissing).toBe(true)
    expect(result.contract.warning).toBe(
      "The stored team key GONE no longer exists. Run `rata admin team list` to see the team keys, then run `rata admin link --team <key>` to repair the link.",
    )
  })
})
