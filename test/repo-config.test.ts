import { nonGitTree, repoTree, withRepoConfig, worktreeTree } from "@test/fixtures/repo"
import { describe, expect, test } from "bun:test"
import { Effect, Option } from "effect"

import { RepoConfigService } from "@/config/repo"
import { teamId } from "@/domain/id"

const linkedTeamId = teamId("00000000-0000-0000-0000-000000000001")
const otherTeamId = teamId("00000000-0000-0000-0000-000000000002")

describe("RepoConfigService.patchLink", () => {
  test("writes the canonical link for the Git common directory from a subdirectory", async () => {
    const lines: string[] = []
    const result = await withRepoConfig(
      repoTree,
      lines,
      Effect.gen(function* writeLink() {
        const service = yield* RepoConfigService
        const written = yield* service.patchLink(
          "/repo/src",
          { team: "RAT", teamId: linkedTeamId },
          null,
        )
        const atRoot = yield* service.read("/repo")
        const atSub = yield* service.read("/repo/src")
        return { atRoot, atSub, written }
      }),
    )

    expect(result.written).toEqual({ team: "RAT", teamId: linkedTeamId })
    expect(result.atRoot).toEqual(Option.some({ team: "RAT", teamId: linkedTeamId }))
    expect(result.atSub).toEqual(Option.some({ team: "RAT", teamId: linkedTeamId }))
    expect(lines).toEqual([])
  })

  test("writes and reads one link across a worktree and the main checkout", async () => {
    const result = await withRepoConfig(
      worktreeTree,
      [],
      Effect.gen(function* readWorktree() {
        const service = yield* RepoConfigService
        yield* service.patchLink(
          "/topic/src",
          { team: "RAT", teamId: linkedTeamId, workspace: "work" },
          null,
        )
        const fromWorktree = yield* service.read("/topic/src")
        const fromMain = yield* service.read("/repo")
        return { fromMain, fromWorktree }
      }),
    )

    expect(result.fromMain).toEqual(
      Option.some({ team: "RAT", teamId: linkedTeamId, workspace: "work" }),
    )
    expect(result.fromWorktree).toEqual(
      Option.some({ team: "RAT", teamId: linkedTeamId, workspace: "work" }),
    )
  })

  test("replaces the canonical link and preserves other fields", async () => {
    const result = await withRepoConfig(
      repoTree,
      [],
      Effect.gen(function* repairLink() {
        const service = yield* RepoConfigService
        return yield* service.patchLink(
          "/repo",
          { team: "RAT", teamId: linkedTeamId },
          { team: "OLD", teamId: otherTeamId, workspace: null },
        )
      }),
      undefined,
      [
        {
          key: "/repo/.git",
          team: "OLD",
          teamId: otherTeamId,
          project: "rata",
          defaultAssignee: "me",
          defaultLabels: ["enhancement"],
          defaultPriority: 3,
        },
      ],
    )

    expect(result).toEqual({
      team: "RAT",
      teamId: linkedTeamId,
      project: "rata",
      defaultAssignee: "me",
      defaultLabels: ["enhancement"],
      defaultPriority: "medium",
    })
  })

  test("rejects a link write when the stored link changed", async () => {
    const result = await withRepoConfig(
      repoTree,
      [],
      Effect.gen(function* rejectStaleLink() {
        const service = yield* RepoConfigService
        const error = yield* Effect.flip(
          service.patchLink(
            "/repo",
            { team: "RAT", teamId: linkedTeamId },
            { team: "OLD", teamId: otherTeamId, workspace: null },
          ),
        )
        const stored = yield* service.read("/repo")
        return { error, stored }
      }),
      undefined,
      [{ key: "/repo/.git", team: "RAT", teamId: linkedTeamId }],
    )

    expect(result.error._tag).toBe("RepoConfigError")
    if (result.error._tag === "RepoConfigError") {
      expect(result.error.code).toBe("conflict")
    }
    expect(result.stored).toEqual(Option.some({ team: "RAT", teamId: linkedTeamId }))
  })
})

describe("RepoConfigService.patchDefaults", () => {
  test("rejects updating defaults when the stored row is missing", async () => {
    const result = await withRepoConfig(
      repoTree,
      [],
      Effect.gen(function* patchMissing() {
        const service = yield* RepoConfigService
        return yield* Effect.flip(service.patchDefaults("/repo", { defaultPriority: "high" }))
      }),
    )

    expect(result._tag).toBe("RepoConfigError")
    if (result._tag === "RepoConfigError") {
      expect(result.code).toBe("conflict")
      expect(result.message).toContain("defaults")
    }
  })

  test("patches only defaults and preserves the canonical link and project", async () => {
    const result = await withRepoConfig(
      repoTree,
      [],
      Effect.gen(function* patchDefaults() {
        const service = yield* RepoConfigService
        return yield* service.patchDefaults("/repo", {
          defaultAssignee: "me",
          defaultLabels: ["bug"],
          defaultPriority: "high",
        })
      }),
      undefined,
      [
        {
          key: "/repo/.git",
          team: "RAT",
          teamId: linkedTeamId,
          project: "rata",
        },
      ],
    )

    expect(result).toEqual({
      team: "RAT",
      teamId: linkedTeamId,
      project: "rata",
      defaultAssignee: "me",
      defaultLabels: ["bug"],
      defaultPriority: "high",
    })
  })
})

describe("RepoConfigService.patchLinkedDefaults", () => {
  test("rejects defaults when the stored link does not match", async () => {
    const result = await withRepoConfig(
      repoTree,
      [],
      Effect.gen(function* rejectChangedTeam() {
        const service = yield* RepoConfigService
        const error = yield* Effect.flip(
          service.patchLinkedDefaults(
            "/repo",
            { defaultPriority: "high" },
            { team: "SCR", teamId: otherTeamId, workspace: null },
          ),
        )
        const stored = yield* service.read("/repo")
        return { error, stored }
      }),
      undefined,
      [{ key: "/repo/.git", team: "RAT", teamId: linkedTeamId }],
    )

    expect(result.error._tag).toBe("RepoConfigError")
    if (result.error._tag === "RepoConfigError") {
      expect(result.error.code).toBe("conflict")
    }
    expect(result.stored).toEqual(Option.some({ team: "RAT", teamId: linkedTeamId }))
  })
})

describe("RepoConfigService.remove", () => {
  test("removes the row and reports whether it existed", async () => {
    const result = await withRepoConfig(
      repoTree,
      [],
      Effect.gen(function* removeRow() {
        const service = yield* RepoConfigService
        const first = yield* service.remove("/repo")
        const second = yield* service.remove("/repo")
        return { first, second, stored: yield* service.read("/repo") }
      }),
      undefined,
      [{ key: "/repo/.git", team: "RAT", teamId: linkedTeamId }],
    )

    expect(result.first).toBe(true)
    expect(result.second).toBe(false)
    expect(result.stored).toEqual(Option.none())
  })

  test("removes the row of a stored ancestor outside Git", async () => {
    const result = await withRepoConfig(
      nonGitTree,
      [],
      Effect.gen(function* removeAncestor() {
        const service = yield* RepoConfigService
        const removed = yield* service.remove("/data/project/src")
        return { removed, stored: yield* service.read("/data/project") }
      }),
      undefined,
      [{ key: "/data/project", team: "RAT", teamId: linkedTeamId }],
    )

    expect(result.removed).toBe(true)
    expect(result.stored).toEqual(Option.none())
  })
})
