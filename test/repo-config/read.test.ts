import { nonGitTree, repoTree, withRepoConfig } from "@test/fixtures/repo"
import { describe, expect, test } from "bun:test"
import { Effect, Option } from "effect"

import { RepoConfigService } from "@/config/repo"

describe("RepoConfigService.read", () => {
  test("returns none without a stored row", async () => {
    const lines: string[] = []
    const result = await withRepoConfig(
      nonGitTree,
      lines,
      Effect.gen(function* readNone() {
        const service = yield* RepoConfigService
        return yield* service.read("/data/project/src")
      }),
    )

    expect(result).toEqual(Option.none())
    expect(lines).toEqual([])
  })

  test("rejects a stored team id that is not a UUID", async () => {
    const result = await withRepoConfig(
      repoTree,
      [],
      Effect.gen(function* readInvalidTeamId() {
        const service = yield* RepoConfigService
        return yield* Effect.flip(service.read("/repo"))
      }),
      undefined,
      [{ key: "/repo/.git", team: "RAT", teamId: "not-a-uuid" }],
    )

    expect(result._tag).toBe("RepoConfigError")
    if (result._tag === "RepoConfigError") {
      expect(result.message).toContain("UUID")
    }
  })

  test("finds the row of a stored ancestor outside Git", async () => {
    const result = await withRepoConfig(
      nonGitTree,
      [],
      Effect.gen(function* readAncestor() {
        const service = yield* RepoConfigService
        const atParent = yield* service.read("/data/project")
        const atChild = yield* service.read("/data/project/src")
        return { atChild, atParent }
      }),
      undefined,
      [{ key: "/data/project", team: "RAT", project: "rata" }],
    )

    expect(result.atParent).toEqual(Option.some({ team: "RAT", project: "rata" }))
    expect(result.atChild).toEqual(Option.some({ team: "RAT", project: "rata" }))
  })
})
