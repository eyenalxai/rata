import type { RepositorySeed } from "@test/fixtures/database"

import { runTest } from "@test/app"
import { makeFakeLinear } from "@test/fake-linear"
import { describe, expect, test } from "bun:test"
import { Effect, Option } from "effect"

import { RepoTeam } from "@/api/repo-team"
import { RepoConfigService } from "@/config/repo"
import { teamId } from "@/domain/id"

const team = {
  id: teamId("00000000-0000-0000-0000-000000000001"),
  key: "RAT",
  name: "Rata",
  timezone: "America/Los_Angeles",
}

const resolveWith = async (repositories: readonly RepositorySeed[]) => {
  const errors: string[] = []
  const result = await runTest(
    {
      http: makeFakeLinear({ teams: [team], labels: [] }).handler,
      repositories,
    },
    Effect.gen(function* resolveTeam() {
      const repoTeam = yield* RepoTeam
      const repoConfig = yield* RepoConfigService
      const resolved = yield* repoTeam.resolve()
      const stored = yield* repoConfig.read(process.cwd())
      return { teamId: resolved, stored }
    }),
    { lines: [], errors },
  )
  return { ...result, stderr: errors }
}

describe("RepoTeam stale links", () => {
  test("repairs a stale key by team id and warns", async () => {
    const result = await resolveWith([
      {
        key: process.cwd(),
        team: "OLD",
        teamId: teamId("00000000-0000-0000-0000-000000000001"),
        project: "rata",
      },
    ])

    expect(String(result.teamId)).toBe("00000000-0000-0000-0000-000000000001")
    expect(result.stored).toEqual(
      Option.some({
        team: "RAT",
        teamId: teamId("00000000-0000-0000-0000-000000000001"),
        project: "rata",
      }),
    )
    expect(result.stderr).toEqual([
      "warning: The stored team key OLD is stale. Repaired the link to RAT.",
    ])
  })

  test("repairs a stale key by team name and warns", async () => {
    const result = await resolveWith([{ key: process.cwd(), team: "Rata" }])

    expect(String(result.teamId)).toBe("00000000-0000-0000-0000-000000000001")
    expect(result.stored).toEqual(
      Option.some({ team: "RAT", teamId: teamId("00000000-0000-0000-0000-000000000001") }),
    )
    expect(result.stderr).toEqual([
      "warning: The stored team key Rata is stale. Repaired the link to RAT.",
    ])
  })

  test("falls back to the key when the stored id is stale and warns", async () => {
    const staleUuid = "11111111-1111-1111-1111-111111111111"
    const result = await resolveWith([
      { key: process.cwd(), team: "RAT", teamId: staleUuid, project: "rata" },
    ])

    expect(result.teamId).toBe(teamId("00000000-0000-0000-0000-000000000001"))
    expect(result.stored).toEqual(
      Option.some({
        team: "RAT",
        teamId: teamId("00000000-0000-0000-0000-000000000001"),
        project: "rata",
      }),
    )
    expect(result.stderr).toEqual([
      `warning: The stored team id ${staleUuid} is stale. Repaired the link to RAT.`,
    ])
  })

  test("stores the team id on a legacy key link without a warning", async () => {
    const result = await resolveWith([{ key: process.cwd(), team: "RAT" }])

    expect(String(result.teamId)).toBe("00000000-0000-0000-0000-000000000001")
    expect(result.stored).toEqual(
      Option.some({ team: "RAT", teamId: teamId("00000000-0000-0000-0000-000000000001") }),
    )
    expect(result.stderr).toEqual([])
  })

  test("fails with the repair path when the key no longer exists", async () => {
    const errors: string[] = []
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const error = await runTest(
      { http: fake.handler, repositories: [{ key: process.cwd(), team: "GONE" }] },
      Effect.gen(function* resolveTeam() {
        const repoTeam = yield* RepoTeam
        return yield* Effect.flip(repoTeam.resolve())
      }),
      { lines: [], errors },
    )

    expect(error._tag).toBe("TeamNotFoundError")
    if (error._tag === "TeamNotFoundError") {
      expect(error.key).toBe("GONE")
    }
    expect(errors).toEqual([])
  })
})
