import type { TestAppServices } from "@test/app"
import type { MemorySeed } from "@test/fake-linear/gateway/model"
import type { RepositorySeed } from "@test/fixtures/database"

import { runTest } from "@test/app"
import { makeFakeLinear } from "@test/fake-linear"
import { makeMemoryGateway } from "@test/fake-linear/gateway/memory"
import { defaultViewer } from "@test/fake-linear/model"
import { describe, expect, test } from "bun:test"
import { Array as Arr, Deferred, Effect, Fiber, Option, Result, Schema } from "effect"

import type { LinearGatewayShape } from "@/linear/gateway"

import { IssueDefaultsService } from "@/config/defaults"
import { LinkService } from "@/config/link"
import { RepoConfigService } from "@/config/repo"
import { labelId, teamId } from "@/domain/id"
import { Viewer } from "@/linear/decode/viewer"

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

const scratch = {
  id: "00000000-0000-0000-0000-000000000002",
  key: "SCR",
  name: "Scratch",
  timezone: "America/Los_Angeles",
}

const runDefaults = <A, E>(
  repositorySeed: readonly RepositorySeed[],
  effect: Effect.Effect<A, E, TestAppServices>,
): Promise<A> => {
  const fake = makeFakeLinear({ teams: [team], labels })
  return runTest({ http: fake.handler, repositories: repositorySeed }, effect)
}

const memorySeed = (): MemorySeed => ({
  viewer: Option.getOrThrow(Schema.decodeOption(Viewer)(defaultViewer)),
  teams: [
    { ...team, id: teamId(team.id) },
    { ...scratch, id: teamId(scratch.id) },
  ],
  labels: Arr.map(labels, (label) => ({
    ...label,
    id: labelId(label.id),
    teamId: teamId(label.teamId),
  })),
})

const gatedGateway = (
  started: Deferred.Deferred<null>,
  resume: Deferred.Deferred<null>,
): LinearGatewayShape => {
  const base = makeMemoryGateway(memorySeed())
  return {
    ...base,
    label: {
      ...base.label,
      listAvailable: (id, options) =>
        Effect.gen(function* gatedLabelLookup() {
          yield* Deferred.succeed(started, null)
          yield* Deferred.await(resume)
          return yield* base.label.listAvailable(id, options)
        }),
    },
  }
}

const keyedGateway = (
  started: Deferred.Deferred<null>,
  resume: Deferred.Deferred<null>,
): LinearGatewayShape => {
  const base = makeMemoryGateway(memorySeed())
  return {
    ...base,
    withKey: (apiKey) => {
      const scoped = base.withKey(apiKey)
      return {
        ...scoped,
        label: {
          ...scoped.label,
          listAvailable: (id, options) =>
            Effect.gen(function* gatedKeyedLabelLookup() {
              yield* Deferred.succeed(started, null)
              yield* Deferred.await(resume)
              return yield* scoped.label.listAvailable(id, options)
            }),
        },
      }
    },
  }
}

const linkedToScratch: readonly RepositorySeed[] = [
  {
    key: process.cwd(),
    team: scratch.key,
    teamId: teamId(scratch.id),
    defaultLabels: ["enhancement"],
    defaultPriority: 3,
  },
]

const runLinkRace = async <A, E>(
  operation: (defaults: IssueDefaultsService["Service"]) => Effect.Effect<A, E>,
) => {
  const started = await Effect.runPromise(Deferred.make<null>())
  const resume = await Effect.runPromise(Deferred.make<null>())
  return runTest(
    { gateway: keyedGateway(started, resume), repositories: linkedToScratch },
    Effect.gen(function* concurrentLink() {
      const defaults = yield* IssueDefaultsService
      const link = yield* LinkService
      const repoConfig = yield* RepoConfigService
      const linking = yield* link
        .link({
          team: Option.some(team.key),
          project: Option.none(),
          workspace: Option.none(),
          create: false,
          name: Option.none(),
          timezone: Option.none(),
        })
        .pipe(Effect.result, Effect.forkChild)
      yield* Deferred.await(started)
      const updated = yield* operation(defaults)
      yield* Deferred.succeed(resume, null)
      const linkOutcome = yield* Fiber.join(linking)
      const stored = yield* repoConfig.read(process.cwd())
      return { linkOutcome, stored, updated }
    }),
  )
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

  test("does not overwrite a link changed during label lookup", async () => {
    const started = await Effect.runPromise(Deferred.make<null>())
    const resume = await Effect.runPromise(Deferred.make<null>())
    const result = await runTest(
      { gateway: gatedGateway(started, resume), repositories: linked },
      Effect.gen(function* changeLinkDuringLookup() {
        const defaults = yield* IssueDefaultsService
        const link = yield* LinkService
        const repoConfig = yield* RepoConfigService
        const setting = yield* defaults
          .set({ labels: ["enhancement"] })
          .pipe(Effect.result, Effect.forkChild)
        yield* Deferred.await(started)
        yield* link.link({
          team: Option.some(scratch.key),
          project: Option.none(),
          workspace: Option.none(),
          create: false,
          name: Option.none(),
          timezone: Option.none(),
        })
        yield* Deferred.succeed(resume, null)
        const outcome = yield* Fiber.join(setting)
        const stored = yield* repoConfig.read(process.cwd())
        return { outcome, stored }
      }),
    )

    expect(Result.isFailure(result.outcome)).toBe(true)
    if (Result.isFailure(result.outcome)) {
      expect(result.outcome.failure._tag).toBe("RepoConfigError")
      if (result.outcome.failure._tag === "RepoConfigError") {
        expect(result.outcome.failure.code).toBe("conflict")
      }
    }
    expect(result.stored).toEqual(Option.some({ team: "SCR", teamId: teamId(scratch.id) }))
  })

  test("keeps independent fields of concurrent updates", async () => {
    const started = await Effect.runPromise(Deferred.make<null>())
    const resume = await Effect.runPromise(Deferred.make<null>())
    const result = await runTest(
      { gateway: gatedGateway(started, resume), repositories: linked },
      Effect.gen(function* updateIndependentDefaults() {
        const defaults = yield* IssueDefaultsService
        const repoConfig = yield* RepoConfigService
        const labelsUpdate = yield* defaults
          .set({ labels: ["enhancement"] })
          .pipe(Effect.result, Effect.forkChild)
        yield* Deferred.await(started)
        const priorityUpdate = yield* defaults.set({ priority: "high" })
        yield* Deferred.succeed(resume, null)
        const labelsOutcome = yield* Fiber.join(labelsUpdate)
        const stored = yield* repoConfig.read(process.cwd())
        return { labelsOutcome, priorityUpdate, stored }
      }),
    )

    expect(Result.isSuccess(result.labelsOutcome)).toBe(true)
    if (Result.isSuccess(result.labelsOutcome)) {
      expect(result.labelsOutcome.success).toEqual({
        assignee: null,
        labels: ["enhancement"],
        priority: "high",
      })
    }
    expect(result.priorityUpdate).toEqual({ assignee: null, labels: [], priority: "high" })
    expect(result.stored).toEqual(
      Option.some({
        team: "RAT",
        teamId: linkedTeam,
        defaultLabels: ["enhancement"],
        defaultPriority: "high",
      }),
    )
  })

  test("keeps a concurrent link and priority update", async () => {
    const result = await runLinkRace((defaults) => defaults.set({ priority: "high" }))

    expect(Result.isSuccess(result.linkOutcome)).toBe(true)
    expect(result.updated).toEqual({ assignee: null, labels: ["enhancement"], priority: "high" })
    expect(result.stored).toEqual(
      Option.some({
        team: "RAT",
        teamId: linkedTeam,
        defaultLabels: ["enhancement"],
        defaultPriority: "high",
      }),
    )
  })

  test("keeps a concurrent link and assignee update", async () => {
    const result = await runLinkRace((defaults) => defaults.set({ assignee: "me" }))

    expect(Result.isSuccess(result.linkOutcome)).toBe(true)
    expect(result.updated).toEqual({
      assignee: "me",
      labels: ["enhancement"],
      priority: "medium",
    })
    expect(result.stored).toEqual(
      Option.some({
        team: "RAT",
        teamId: linkedTeam,
        defaultAssignee: "me",
        defaultLabels: ["enhancement"],
        defaultPriority: "medium",
      }),
    )
  })

  test("keeps a concurrent link and defaults unset", async () => {
    const result = await runLinkRace((defaults) =>
      defaults.unset({ assignee: false, labels: true, priority: true }),
    )

    expect(Result.isSuccess(result.linkOutcome)).toBe(true)
    expect(result.updated).toEqual({ assignee: null, labels: [], priority: null })
    expect(result.stored).toEqual(Option.some({ team: "RAT", teamId: linkedTeam }))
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
