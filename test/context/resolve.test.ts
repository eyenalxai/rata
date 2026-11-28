import type { TestAppServices } from "@test/app"
import type { MemorySeed, MemoryTeam } from "@test/fake-linear/gateway/model"
import type { CacheSeed, RepositorySeed } from "@test/fixtures/database"

import { runTest } from "@test/app"
import { countingGateway } from "@test/fake-linear/gateway/counting"
import { defaultPriorities, defaultViewer } from "@test/fake-linear/model"
import { describe, expect, test } from "bun:test"
import { Clock, Effect, Option, Schema } from "effect"

import type { TeamLabel, TeamState } from "@/linear/decode/team"

import { hashApiKey } from "@/context/key-hash"
import { ContextResolver } from "@/context/resolve"
import { labelId, teamId, workflowStateId } from "@/domain/id"
import { TeamDetail } from "@/linear/decode/team"
import { Viewer } from "@/linear/decode/viewer"

const viewer = Option.getOrThrow(Schema.decodeOption(Viewer)(defaultViewer))

const todoState: TeamState = {
  id: workflowStateId("s-todo"),
  name: "Todo",
  type: "unstarted",
  position: 1,
}
const doneState: TeamState = {
  id: workflowStateId("s-done"),
  name: "Done",
  type: "completed",
  position: 2,
}
const oldDoneState: TeamState = {
  id: workflowStateId("s-done"),
  name: "Old Done",
  type: "completed",
  position: 2,
}
const agentLabel: TeamLabel = {
  id: labelId("l1"),
  name: "ready-for-agent",
  color: "#111111",
  scope: "team",
}
const bugLabel: TeamLabel = {
  id: labelId("l2"),
  name: "bug",
  color: "#EB5757",
  scope: "workspace",
}

const team: MemoryTeam = {
  id: teamId("00000000-0000-0000-0000-000000000001"),
  key: "RAT",
  name: "Rata",
  timezone: "America/Los_Angeles",
  states: [todoState, doneState],
  labels: [agentLabel, bugLabel],
  members: [
    {
      id: viewer.id,
      name: viewer.name,
      displayName: viewer.displayName,
      email: viewer.email,
      active: true,
    },
  ],
  priorities: [...defaultPriorities],
}

const otherTeam: MemoryTeam = {
  id: teamId("00000000-0000-0000-0000-000000000002"),
  key: "OPS",
  name: "Operations",
  timezone: "America/New_York",
  states: [],
  labels: [],
  members: [],
  priorities: [...defaultPriorities],
}

const seed: MemorySeed = {
  viewer,
  teams: [team, otherTeam],
  labels: [],
}

const repositories: readonly RepositorySeed[] = [
  {
    key: process.cwd(),
    team: "RAT",
    teamId: "00000000-0000-0000-0000-000000000001",
    project: "Tracker",
    defaultAssignee: "me",
    defaultLabels: ["ready-for-agent"],
    defaultPriority: 3,
  },
]

const env = { HOME: "/home/test", LINEAR_API_KEY: "test-key" }

const runContext = <A, E>(
  counting: ReturnType<typeof countingGateway>,
  effect: Effect.Effect<A, E, TestAppServices>,
  options: { readonly cache?: CacheSeed; readonly repositories?: typeof repositories } = {},
) =>
  runTest(
    {
      cache: options.cache,
      env,
      gateway: counting.gateway,
      repositories: options.repositories ?? repositories,
    },
    effect,
  )

const cachedTeam = (options: {
  readonly key?: string
  readonly states?: readonly TeamState[]
  readonly labels?: readonly TeamLabel[]
}): TeamDetail =>
  Option.getOrThrow(
    Schema.decodeOption(TeamDetail)({
      id: team.id,
      key: options.key ?? team.key,
      name: team.name,
      timezone: team.timezone,
      states: options.states ?? [],
      labels: options.labels ?? [],
      members: [],
      priorities: [...defaultPriorities],
    }),
  )

const warmCache = (detail: TeamDetail, fetchedAt: number): CacheSeed => {
  const keyHash = hashApiKey("test-key")
  return {
    teams: [{ profile: "env", teamId: team.id, keyHash, detail, fetchedAt }],
    viewers: [{ profile: "env", keyHash, viewer, fetchedAt }],
  }
}

describe("ResolvedContext", () => {
  test("resolves the root, profile, viewer, team, states, labels and defaults", async () => {
    const counting = countingGateway(seed)
    const context = await runContext(
      counting,
      Effect.gen(function* resolveContext() {
        const resolver = yield* ContextResolver
        return yield* resolver.resolve({})
      }),
    )

    expect(context.root.length).toBeGreaterThan(0)
    expect(context.profile).toBeNull()
    expect(context.keySource).toBe("env")
    expect(context.viewer).toEqual(viewer)
    expect(context.team?.identity).toMatchObject({
      id: "00000000-0000-0000-0000-000000000001",
      key: "RAT",
      name: "Rata",
    })
    expect(context.states.map((state) => state.name)).toEqual(["Todo", "Done"])
    expect(context.labels.map((label) => label.name)).toEqual(["ready-for-agent", "bug"])
    expect(context.defaults).toEqual({
      assignee: "me",
      labels: ["ready-for-agent"],
      priority: "medium",
    })
    expect(context.project).toBe("Tracker")
    expect(context.storedTeam).toBe("RAT")
    expect(context.warning).toBeNull()
    expect(counting.counts.viewer()).toBe(1)
    expect(counting.counts.details()).toBe(1)
  })

  test("returns the same value on the second resolve", async () => {
    const counting = countingGateway(seed)
    const result = await runContext(
      counting,
      Effect.gen(function* resolveTwice() {
        const resolver = yield* ContextResolver
        const first = yield* resolver.resolve({})
        const second = yield* resolver.resolve({})
        return { first, second }
      }),
    )

    expect(result.second).toBe(result.first)
    expect(counting.counts.viewer()).toBe(1)
    expect(counting.counts.details()).toBe(1)
    expect(counting.counts.byId()).toBe(1)
  })

  test("reads Linear again when refresh is set", async () => {
    const counting = countingGateway(seed)
    await runContext(
      counting,
      Effect.gen(function* refreshContext() {
        const resolver = yield* ContextResolver
        yield* resolver.resolve({})
        counting.counts.reset()
        return yield* resolver.resolve({ refresh: true })
      }),
    )

    expect(counting.counts.viewer()).toBe(1)
    expect(counting.counts.details()).toBe(1)
  })

  test("resolves an explicit team instead of the linked team", async () => {
    const counting = countingGateway(seed)
    const context = await runContext(
      counting,
      Effect.gen(function* resolveOtherTeam() {
        const resolver = yield* ContextResolver
        return yield* resolver.resolve({ team: "OPS" })
      }),
    )

    expect(String(context.team?.identity.id)).toBe("00000000-0000-0000-0000-000000000002")
    expect(context.states).toEqual([])
    expect(counting.counts.byKey()).toBe(1)
  })

  test("fails when a team is required and the repository has no link", async () => {
    const counting = countingGateway(seed)
    const error = await runContext(
      counting,
      Effect.gen(function* requireTeam() {
        const resolver = yield* ContextResolver
        return yield* Effect.flip(resolver.resolve({ requireTeam: true }))
      }),
      { repositories: [] },
    )

    expect(error._tag).toBe("TeamResolutionError")
    if (error._tag === "TeamResolutionError") {
      expect(error.message).toBe("No team. Pass --team, or run `rata admin link`.")
    }
  })

  test("serves a warm team and viewer cache without a gateway read", async () => {
    const counting = countingGateway(seed)
    const keyHash = hashApiKey("test-key")
    const fetchedAt = await Effect.runPromise(Clock.currentTimeMillis)
    const detail = Option.getOrThrow(
      Schema.decodeOption(TeamDetail)({
        id: team.id,
        key: team.key,
        name: team.name,
        timezone: team.timezone,
        states: team.states ?? [],
        labels: team.labels ?? [],
        members: (team.members ?? []).map(({ id, name, displayName, email }) => ({
          id,
          name,
          displayName,
          email,
        })),
        priorities: team.priorities ?? [],
      }),
    )
    const cache: CacheSeed = {
      teams: [
        {
          profile: "env",
          teamId: "00000000-0000-0000-0000-000000000001",
          keyHash,
          detail,
          fetchedAt,
        },
      ],
      viewers: [
        {
          profile: "env",
          keyHash,
          viewer,
          fetchedAt,
        },
      ],
    }
    const context = await runContext(
      counting,
      Effect.gen(function* resolveWarm() {
        const resolver = yield* ContextResolver
        return yield* resolver.resolve({})
      }),
      { cache },
    )

    expect(String(context.team?.identity.id)).toBe("00000000-0000-0000-0000-000000000001")
    expect(counting.counts.viewer()).toBe(0)
    expect(counting.counts.details()).toBe(0)
  })

  test("refreshes once for two unknown names in one command", async () => {
    const counting = countingGateway(seed)
    const fetchedAt = await Effect.runPromise(Clock.currentTimeMillis)
    const cache = warmCache(cachedTeam({ states: [todoState], labels: [agentLabel] }), fetchedAt)
    const result = await runContext(
      counting,
      Effect.gen(function* resolveUnknownNames() {
        const resolver = yield* ContextResolver
        const context = yield* resolver.resolve({})
        counting.counts.reset()
        const states = yield* resolver.resolveNames(context, { states: ["Done"] })
        const labels = yield* resolver.resolveNames(context, { labels: ["bug"] })
        return { label: labels.labels.get("bug"), state: states.states.get("done") }
      }),
      { cache },
    )

    expect(result.state?.name).toBe("Done")
    expect(result.label?.name).toBe("bug")
    expect(counting.counts.viewer()).toBe(0)
    expect(counting.counts.byId()).toBe(1)
    expect(counting.counts.details()).toBe(1)
  })

  test("keeps one refresh when two unknown names stay missing", async () => {
    const counting = countingGateway(seed)
    const fetchedAt = await Effect.runPromise(Clock.currentTimeMillis)
    const cache = warmCache(cachedTeam({ states: [todoState], labels: [agentLabel] }), fetchedAt)
    const result = await runContext(
      counting,
      Effect.gen(function* resolveMissingNames() {
        const resolver = yield* ContextResolver
        const context = yield* resolver.resolve({})
        counting.counts.reset()
        const state = yield* Effect.flip(resolver.resolveNames(context, { states: ["Nope"] }))
        const label = yield* Effect.flip(resolver.resolveNames(context, { labels: ["nope"] }))
        return { label, state }
      }),
      { cache },
    )

    expect(result.state._tag).toBe("ContextStateNotFoundError")
    expect(result.label._tag).toBe("ContextLabelNotFoundError")
    expect(counting.counts.byId()).toBe(1)
    expect(counting.counts.details()).toBe(1)
  })

  test("refreshes by team id when the cached team key is stale", async () => {
    const counting = countingGateway(seed)
    const fetchedAt = await Effect.runPromise(Clock.currentTimeMillis)
    const cache = warmCache(
      cachedTeam({ key: "OLD", states: [todoState], labels: [agentLabel] }),
      fetchedAt,
    )
    const result = await runContext(
      counting,
      Effect.gen(function* resolveRenamedTeam() {
        const resolver = yield* ContextResolver
        const context = yield* resolver.resolve({})
        counting.counts.reset()
        const names = yield* resolver.resolveNames(context, {
          states: ["Done"],
          labels: ["bug"],
        })
        return { key: context.team?.identity.key, names }
      }),
      { cache },
    )

    expect(result.key).toBe("OLD")
    expect(result.names.states.get("done")?.name).toBe("Done")
    expect(result.names.labels.get("bug")?.name).toBe("bug")
    expect(counting.counts.byKey()).toBe(0)
    expect(counting.counts.byId()).toBe(1)
    expect(counting.counts.details()).toBe(1)
  })

  test("uses the forced refresh for names and drops stale state names", async () => {
    const counting = countingGateway(seed)
    const fetchedAt = await Effect.runPromise(Clock.currentTimeMillis)
    const cache = warmCache(cachedTeam({ states: [oldDoneState], labels: [] }), fetchedAt)
    const result = await runContext(
      counting,
      Effect.gen(function* resolveAfterForcedRefresh() {
        const resolver = yield* ContextResolver
        const stale = yield* resolver.resolve({})
        counting.counts.reset()
        yield* resolver.resolve({ refresh: true })
        const fresh = yield* resolver.resolveNames(stale, { states: ["Done"] })
        const staleError = yield* Effect.flip(
          resolver.resolveNames(stale, { states: ["Old Done"] }),
        )
        return { fresh, staleError }
      }),
      { cache },
    )

    expect(result.fresh.states.get("done")?.name).toBe("Done")
    expect(result.staleError._tag).toBe("ContextStateNotFoundError")
    expect(counting.counts.details()).toBe(1)
  })

  test("does not refresh names again after a forced refresh", async () => {
    const counting = countingGateway(seed)
    const fetchedAt = await Effect.runPromise(Clock.currentTimeMillis)
    const cache = warmCache(cachedTeam({ states: [todoState], labels: [] }), fetchedAt)
    const result = await runContext(
      counting,
      Effect.gen(function* resolveMissingAfterForcedRefresh() {
        const resolver = yield* ContextResolver
        const stale = yield* resolver.resolve({})
        counting.counts.reset()
        yield* resolver.resolve({ refresh: true })
        return yield* Effect.flip(resolver.resolveNames(stale, { states: ["Nope"] }))
      }),
      { cache },
    )

    expect(result._tag).toBe("ContextStateNotFoundError")
    expect(counting.counts.details()).toBe(1)
  })
})
