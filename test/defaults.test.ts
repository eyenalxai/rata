import type { TestAppServices } from "@test/app"
import type { RepositorySeed } from "@test/fixtures/database"

import { runTest } from "@test/app"
import { makeFakeLinear } from "@test/fake-linear"
import { describe, expect, test } from "bun:test"
import { Effect, Option } from "effect"

import { IssueDefaultsService } from "@/config/defaults"
import { RepoConfigService } from "@/config/repo"
import { teamId } from "@/domain/id"

const team = {
  id: "00000000-0000-0000-0000-000000000001",
  key: "RAT",
  name: "Rata",
  timezone: "America/Los_Angeles",
}
const labels = [
  {
    id: "l-enh",
    name: "enhancement",
    color: "#111111",
    teamId: "00000000-0000-0000-0000-000000000001",
  },
  { id: "l-bug", name: "bug", color: "#EB5757", teamId: "00000000-0000-0000-0000-000000000001" },
]

const linkedTeam = teamId("00000000-0000-0000-0000-000000000001")
const linked: readonly RepositorySeed[] = [{ key: process.cwd(), team: "RAT", teamId: linkedTeam }]

const runDefaults = <A, E>(
  repositorySeed: readonly RepositorySeed[],
  effect: Effect.Effect<A, E, TestAppServices>,
): Promise<A> => {
  const fake = makeFakeLinear({ teams: [team], labels })
  return runTest({ http: fake.handler, repositories: repositorySeed }, effect)
}

describe("IssueDefaultsService.set", () => {
  test("stores each default in the repository config", async () => {
    const result = await runDefaults(
      linked,
      Effect.gen(function* setDefaults() {
        const service = yield* IssueDefaultsService
        const repoConfig = yield* RepoConfigService
        const defaults = yield* service.set({
          assignee: "me",
          labels: ["enhancement"],
          priority: "medium",
        })
        const stored = yield* repoConfig.read(process.cwd())
        return { defaults, stored }
      }),
    )

    expect(result.defaults).toEqual({
      assignee: "me",
      labels: ["enhancement"],
      priority: "medium",
    })
    expect(result.stored).toEqual(
      Option.some({
        team: "RAT",
        teamId: teamId("00000000-0000-0000-0000-000000000001"),
        defaultAssignee: "me",
        defaultLabels: ["enhancement"],
        defaultPriority: "medium",
      }),
    )
  })

  test("resolves the labels against the linked team and deduplicates them", async () => {
    const defaults = await runDefaults(
      linked,
      Effect.gen(function* setDefaults() {
        const service = yield* IssueDefaultsService
        return yield* service.set({ labels: ["Enhancement", "enhancement", "bug"] })
      }),
    )

    expect(defaults.labels).toEqual(["enhancement", "bug"])
  })

  test("rejects an invalid assignee and leaves the stored config unchanged", async () => {
    const result = await runDefaults(
      linked,
      Effect.gen(function* setDefaults() {
        const service = yield* IssueDefaultsService
        const repoConfig = yield* RepoConfigService
        const error = yield* Effect.flip(service.set({ assignee: "alice" }))
        const stored = yield* repoConfig.read(process.cwd())
        return { error, stored }
      }),
    )

    expect(result.error._tag).toBe("AssigneeInputError")
    expect(result.stored).toEqual(Option.some({ team: "RAT", teamId: linkedTeam }))
  })

  test("rejects an unknown assignee UUID and leaves the stored config unchanged", async () => {
    const result = await runDefaults(
      linked,
      Effect.gen(function* setDefaults() {
        const service = yield* IssueDefaultsService
        const repoConfig = yield* RepoConfigService
        const error = yield* Effect.flip(
          service.set({ assignee: "00000000-0000-4000-8000-000000000000" }),
        )
        const stored = yield* repoConfig.read(process.cwd())
        return { error, stored }
      }),
    )

    expect(result.error._tag).toBe("AssigneeNotFoundError")
    expect(result.stored).toEqual(Option.some({ team: "RAT", teamId: linkedTeam }))
  })

  test("rejects a carried invalid stored assignee without writing", async () => {
    const result = await runDefaults(
      [{ key: process.cwd(), team: "RAT", teamId: linkedTeam, defaultAssignee: "alice" }],
      Effect.gen(function* setDefaults() {
        const service = yield* IssueDefaultsService
        const repoConfig = yield* RepoConfigService
        const error = yield* Effect.flip(service.set({ priority: "high" }))
        const stored = yield* repoConfig.read(process.cwd())
        return { error, stored }
      }),
    )

    expect(result.error._tag).toBe("AssigneeInputError")
    expect(result.stored).toEqual(
      Option.some({ team: "RAT", teamId: linkedTeam, defaultAssignee: "alice" }),
    )
  })

  test("fails with not_found and writes nothing for a missing label", async () => {
    const result = await runDefaults(
      linked,
      Effect.gen(function* setDefaults() {
        const service = yield* IssueDefaultsService
        const repoConfig = yield* RepoConfigService
        const error = yield* Effect.flip(service.set({ labels: ["missing"] }))
        const stored = yield* repoConfig.read(process.cwd())
        return { error, stored }
      }),
    )

    expect(result.error._tag).toBe("LabelNotFoundError")
    expect(result.stored).toEqual(
      Option.some({ team: "RAT", teamId: teamId("00000000-0000-0000-0000-000000000001") }),
    )
  })

  test("rejects a legacy key-only link with a relink error", async () => {
    const error = await runDefaults(
      [{ key: process.cwd(), team: "RAT" }],
      Effect.gen(function* setDefaults() {
        const service = yield* IssueDefaultsService
        return yield* Effect.flip(service.set({ priority: "high" }))
      }),
    )

    expect(error._tag).toBe("TeamNotFoundError")
    if (error._tag === "TeamNotFoundError") {
      expect(error.key).toBe("RAT")
    }
  })

  test("repairs a canonical stale link before writing defaults", async () => {
    const result = await runDefaults(
      [{ key: process.cwd(), team: "OLD", teamId: linkedTeam }],
      Effect.gen(function* setDefaults() {
        const service = yield* IssueDefaultsService
        const repoConfig = yield* RepoConfigService
        const defaults = yield* service.set({ priority: "high" })
        const stored = yield* repoConfig.read(process.cwd())
        return { defaults, stored }
      }),
    )

    expect(result.defaults.priority).toBe("high")
    expect(result.stored).toEqual(
      Option.some({ team: "RAT", teamId: linkedTeam, defaultPriority: "high" }),
    )
  })

  test("fails with not_linked without a repository link", async () => {
    const error = await runDefaults(
      [],
      Effect.gen(function* setDefaults() {
        const service = yield* IssueDefaultsService
        return yield* Effect.flip(service.set({ priority: "high" }))
      }),
    )

    expect(error._tag).toBe("TeamResolutionError")
  })

  test("clears a field with none and writes nothing on a dry run", async () => {
    const result = await runDefaults(
      [
        {
          key: process.cwd(),
          team: "RAT",
          teamId: linkedTeam,
          defaultAssignee: "me",
          defaultPriority: 3,
        },
      ],
      Effect.gen(function* setDefaults() {
        const service = yield* IssueDefaultsService
        const repoConfig = yield* RepoConfigService
        const plan = yield* service.set({ assignee: "none", priority: "none", dryRun: true })
        const stored = yield* repoConfig.read(process.cwd())
        return { plan, stored }
      }),
    )

    expect(result.plan).toEqual({ assignee: null, labels: [], priority: null })
    expect(result.stored).toEqual(
      Option.some({
        team: "RAT",
        teamId: teamId("00000000-0000-0000-0000-000000000001"),
        defaultAssignee: "me",
        defaultPriority: "medium",
      }),
    )
  })
})

describe("IssueDefaultsService.show", () => {
  test("rejects an invalid stored default assignee", async () => {
    const result = await runDefaults(
      [{ key: process.cwd(), team: "RAT", teamId: linkedTeam, defaultAssignee: "alice" }],
      Effect.gen(function* showDefaults() {
        const service = yield* IssueDefaultsService
        const repoConfig = yield* RepoConfigService
        const error = yield* Effect.flip(service.show)
        const stored = yield* repoConfig.read(process.cwd())
        return { error, stored }
      }),
    )

    expect(result.error._tag).toBe("AssigneeInputError")
    expect(result.stored).toEqual(
      Option.some({ team: "RAT", teamId: linkedTeam, defaultAssignee: "alice" }),
    )
  })
})

describe("IssueDefaultsService.unset", () => {
  test("rejects a carried invalid stored assignee without writing", async () => {
    const result = await runDefaults(
      [{ key: process.cwd(), team: "RAT", teamId: linkedTeam, defaultAssignee: "alice" }],
      Effect.gen(function* unsetDefaults() {
        const service = yield* IssueDefaultsService
        const repoConfig = yield* RepoConfigService
        const error = yield* Effect.flip(
          service.unset({ assignee: false, labels: true, priority: false }),
        )
        const stored = yield* repoConfig.read(process.cwd())
        return { error, stored }
      }),
    )

    expect(result.error._tag).toBe("AssigneeInputError")
    expect(result.stored).toEqual(
      Option.some({ team: "RAT", teamId: linkedTeam, defaultAssignee: "alice" }),
    )
  })

  test("clears an invalid stored assignee when unsetting the assignee", async () => {
    const result = await runDefaults(
      [{ key: process.cwd(), team: "RAT", teamId: linkedTeam, defaultAssignee: "alice" }],
      Effect.gen(function* unsetDefaults() {
        const service = yield* IssueDefaultsService
        const repoConfig = yield* RepoConfigService
        const defaults = yield* service.unset({
          assignee: true,
          labels: false,
          priority: false,
        })
        const stored = yield* repoConfig.read(process.cwd())
        return { defaults, stored }
      }),
    )

    expect(result.defaults).toEqual({ assignee: null, labels: [], priority: null })
    expect(result.stored).toEqual(Option.some({ team: "RAT", teamId: linkedTeam }))
  })

  test("clears only the named fields", async () => {
    const result = await runDefaults(
      [
        {
          key: process.cwd(),
          team: "RAT",
          teamId: linkedTeam,
          defaultAssignee: "me",
          defaultLabels: ["enhancement"],
          defaultPriority: 3,
        },
      ],
      Effect.gen(function* unsetDefaults() {
        const service = yield* IssueDefaultsService
        const defaults = yield* service.unset({
          assignee: false,
          labels: true,
          priority: false,
        })
        const stored = yield* service.show
        return { defaults, stored }
      }),
    )

    expect(result.defaults).toEqual({ assignee: "me", labels: [], priority: "medium" })
    expect(result.stored).toEqual({ assignee: "me", labels: [], priority: "medium" })
  })

  test("works without a link and returns empty defaults", async () => {
    const defaults = await runDefaults(
      [],
      Effect.gen(function* unsetDefaults() {
        const service = yield* IssueDefaultsService
        return yield* service.unset({ assignee: true, labels: true, priority: true })
      }),
    )

    expect(defaults).toEqual({ assignee: null, labels: [], priority: null })
  })

  test("does not write on a dry run", async () => {
    const result = await runDefaults(
      [
        {
          key: process.cwd(),
          team: "RAT",
          teamId: linkedTeam,
          defaultLabels: ["enhancement"],
          defaultPriority: 3,
        },
      ],
      Effect.gen(function* unsetDefaults() {
        const service = yield* IssueDefaultsService
        const repoConfig = yield* RepoConfigService
        const plan = yield* service.unset({
          assignee: false,
          labels: true,
          priority: false,
          dryRun: true,
        })
        const stored = yield* repoConfig.read(process.cwd())
        return { plan, stored }
      }),
    )

    expect(result.plan).toEqual({ assignee: null, labels: [], priority: "medium" })
    expect(result.stored).toEqual(
      Option.some({
        team: "RAT",
        teamId: linkedTeam,
        defaultLabels: ["enhancement"],
        defaultPriority: "medium",
      }),
    )
  })
})
