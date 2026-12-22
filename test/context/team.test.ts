import type { TestAppOptions, TestAppServices } from "@test/app"
import type { FakeLabel, FakeTeam, FakeTeamMember, FakeTeamState } from "@test/fake-linear/model"
import type { CacheSeed } from "@test/fixtures/cache"

import { runTest } from "@test/app"
import { makeFakeLinear } from "@test/fake-linear"
import { defaultPriorities, defaultViewer } from "@test/fake-linear/model"
import { cacheCredential } from "@test/fixtures/cache"
import { fakeTerminal } from "@test/terminal-harness"
import { describe, expect, test } from "bun:test"
import { Array as Arr, Clock, Effect, Option, Schema, String as Str } from "effect"

import type { AuthCredential } from "@/config/auth"
import type { StateType } from "@/domain/workflow-state"

import { LinkService } from "@/config/link"
import { currentDirectory, RepoConfigService } from "@/config/repo"
import { ContextResolver } from "@/context/resolve"
import { teamId } from "@/domain/id"
import { TeamDetail } from "@/linear/decode/team"
import { Viewer } from "@/linear/decode/viewer"
import { contextCacheTtlMillis } from "@/local/context-cache"

const teamUuid = "0f8fad5b-d9cb-469f-a165-70867728950e"

const states: readonly (Omit<FakeTeamState, "type"> & { readonly type: StateType })[] = [
  { id: "state-todo", name: "Todo", type: "unstarted", position: 1 },
  { id: "state-progress", name: "In Progress", type: "started", position: 2 },
  { id: "state-done", name: "Done", type: "completed", position: 3 },
]

const members: readonly FakeTeamMember[] = [
  {
    id: defaultViewer.id,
    name: defaultViewer.name,
    displayName: defaultViewer.displayName,
    email: defaultViewer.email,
    active: true,
  },
]

const labels: readonly FakeLabel[] = [
  { id: "label-bug", name: "bug", color: "#EB5757", teamId: teamUuid },
  { id: "label-enhancement", name: "enhancement", color: "#5E6AD2", teamId: teamUuid },
]

const team: FakeTeam = {
  id: teamUuid,
  key: "RAT",
  name: "Rata",
  timezone: "America/Los_Angeles",
  states,
  members,
}

const detail: TeamDetail = Option.getOrThrow(
  Schema.decodeOption(TeamDetail)({
    id: team.id,
    key: team.key,
    name: team.name,
    timezone: team.timezone,
    states,
    labels: Arr.map(
      labels,
      (label): { id: string; name: string; color: string; scope: "team" } => ({
        id: label.id,
        name: label.name,
        color: label.color,
        scope: "team",
      }),
    ),
    members: Arr.map(members, ({ id, name, displayName, email }) => ({
      id,
      name,
      displayName,
      email,
    })),
    priorities: [...defaultPriorities],
  }),
)

const viewer = Option.getOrThrow(Schema.decodeOption(Viewer)(defaultViewer))

const seed = { teams: [team], labels }

const repository = [{ key: process.cwd(), team: "RAT", teamId: team.id }]

const defaultCredential = cacheCredential("test-key")

const runContext = <A, E>(
  fake: ReturnType<typeof makeFakeLinear>,
  effect: Effect.Effect<A, E, TestAppServices>,
  options: Omit<TestAppOptions, "http"> = {},
) =>
  runTest(
    {
      cache: options.cache,
      env: options.env,
      http: fake.handler,
      profiles: options.profiles,
      repositories: options.repositories ?? repository,
      terminal: options.terminal,
    },
    effect,
  )

const now = (): Promise<number> => Effect.runPromise(Clock.currentTimeMillis)

const warmCache = async (overrides: {
  readonly credential?: AuthCredential
  readonly detail?: TeamDetail
  readonly fetchedAt?: number
}): Promise<CacheSeed> => {
  const credential = overrides.credential ?? defaultCredential
  const fetchedAt = overrides.fetchedAt ?? (await now())
  return {
    teams: [
      {
        credential,
        teamId: teamId(team.id),
        detail: overrides.detail ?? detail,
        fetchedAt,
      },
    ],
    viewers: [{ credential, viewer, fetchedAt }],
  }
}

describe("ContextResolver resolution", () => {
  test("reads once on a miss and then serves the cache", async () => {
    const fake = makeFakeLinear(seed)
    const result = await runContext(
      fake,
      Effect.gen(function* readTwice() {
        const context = yield* ContextResolver
        const first = yield* context.resolve({})
        const afterFirst = fake.requests.length
        const second = yield* context.resolve({})
        return { first, second, afterFirst, afterSecond: fake.requests.length }
      }),
    )

    expect(result.afterFirst).toBeGreaterThan(0)
    expect(result.afterSecond).toBe(result.afterFirst)
    expect(result.first.team?.detail.states).toHaveLength(3)
    expect(result.second.team?.detail.id).toBe(detail.id)
    expect(result.second.team?.ageSeconds).toBe(0)
  })

  test("refreshes when the cache is older than seven days", async () => {
    const fake = makeFakeLinear(seed)
    const fetchedAt = await now()
    const stale = await warmCache({ fetchedAt: fetchedAt - contextCacheTtlMillis - 1000 })
    const result = await runContext(
      fake,
      Effect.gen(function* readExpired() {
        const context = yield* ContextResolver
        return yield* context.resolve({})
      }),
      { cache: stale },
    )

    expect(fake.requests.length).toBeGreaterThan(0)
    expect(result.team?.detail.key).toBe(team.key)
  })

  test("refreshes when the cached team and viewer are timestamped in the future", async () => {
    const fake = makeFakeLinear(seed)
    const future = (await now()) + 60_000
    const result = await runContext(
      fake,
      Effect.gen(function* readFutureCache() {
        const context = yield* ContextResolver
        yield* context.resolve({})
        const afterFirst = Arr.map(fake.requests, (request) => request.query)
        const second = yield* context.resolve({ teamId: teamId(team.id) })
        return { afterFirst, afterSecond: fake.requests.length, second }
      }),
      { cache: await warmCache({ fetchedAt: future }) },
    )

    expect(Arr.some(result.afterFirst, (query) => Str.includes("query Viewer")(query))).toBe(true)
    expect(Arr.some(result.afterFirst, (query) => Str.includes("query TeamStates")(query))).toBe(
      true,
    )
    expect(result.afterSecond).toBe(result.afterFirst.length)
    expect(result.second.team?.detail.key).toBe(team.key)
  })

  test("refreshes when the API key changed", async () => {
    const fake = makeFakeLinear(seed)
    const oldCache = await warmCache({ credential: cacheCredential("old-key") })
    const result = await runContext(
      fake,
      Effect.gen(function* readWithNewKey() {
        const context = yield* ContextResolver
        const first = yield* context.resolve({})
        const afterFirst = fake.requests.length
        const second = yield* context.resolve({})
        return { first, second, afterFirst, afterSecond: fake.requests.length }
      }),
      { cache: oldCache, env: { HOME: "/home/test", LINEAR_API_KEY: "new-key" } },
    )

    expect(result.afterFirst).toBeGreaterThan(0)
    expect(result.afterSecond).toBe(result.afterFirst)
    expect(result.second.team?.detail.key).toBe(team.key)
  })

  test("treats another profile as a cache miss", async () => {
    const fake = makeFakeLinear(seed)
    const result = await runContext(
      fake,
      Effect.gen(function* readWithProfile() {
        const context = yield* ContextResolver
        return yield* context.resolve({})
      }),
      {
        cache: await warmCache({}),
        env: { HOME: "/home/test" },
        profiles: [{ name: "default", apiKey: "test-key", isDefault: true }],
      },
    )

    expect(fake.requests.length).toBeGreaterThan(0)
    expect(result.team?.detail.id).toBe(detail.id)
  })

  test("falls back to the key and repairs a stale stored UUID", async () => {
    const fake = makeFakeLinear(seed)
    const staleUuid = "11111111-1111-1111-1111-111111111111"
    const result = await runContext(
      fake,
      Effect.gen(function* readStaleId() {
        const context = yield* ContextResolver
        const repoConfig = yield* RepoConfigService
        const resolved = yield* context.resolve({})
        const directory = yield* currentDirectory
        const stored = yield* repoConfig.read(directory)
        return { resolved, stored }
      }),
      { repositories: [{ key: process.cwd(), team: "RAT", teamId: staleUuid }] },
    )

    expect(fake.requests.length).toBeGreaterThan(0)
    expect(result.resolved.team?.detail.id).toBe(detail.id)
    expect(result.resolved.warning).toBe(
      `The stored team id ${staleUuid} is stale. Repaired the link to RAT.`,
    )
    expect(result.stored).toEqual(Option.some({ team: "RAT", teamId: teamId(teamUuid) }))
  })

  test("keeps a linked key when the warm cache holds an older key", async () => {
    const fake = makeFakeLinear(seed)
    const olderDetail = Option.getOrThrow(
      Schema.decodeOption(TeamDetail)({
        ...detail,
        key: "OLD",
      }),
    )
    const result = await runContext(
      fake,
      Effect.gen(function* readWarmRepair() {
        const context = yield* ContextResolver
        const repoConfig = yield* RepoConfigService
        const resolved = yield* context.resolve({})
        const directory = yield* currentDirectory
        const stored = yield* repoConfig.read(directory)
        return { resolved, stored }
      }),
      {
        cache: await warmCache({ detail: olderDetail }),
        repositories: [{ key: process.cwd(), team: "RAT", teamId: teamUuid }],
      },
    )

    expect(result.stored).toEqual(Option.some({ team: "RAT", teamId: teamId(teamUuid) }))
    expect(result.resolved.warning).toBeNull()
  })

  test("keeps a re-linked key after a warm cache read", async () => {
    const fake = makeFakeLinear(seed)
    const olderDetail = Option.getOrThrow(
      Schema.decodeOption(TeamDetail)({
        ...detail,
        key: "OLD",
      }),
    )
    const result = await runContext(
      fake,
      Effect.gen(function* relink() {
        const link = yield* LinkService
        const context = yield* ContextResolver
        const repoConfig = yield* RepoConfigService
        yield* link.link({
          team: Option.some("RAT"),
          project: Option.none(),
          workspace: Option.none(),
          create: false,
          name: Option.none(),
          timezone: Option.none(),
        })
        const afterLinkDirectory = yield* currentDirectory
        const afterLink = yield* repoConfig.read(afterLinkDirectory)
        const resolved = yield* context.resolve({})
        const afterReadDirectory = yield* currentDirectory
        const afterRead = yield* repoConfig.read(afterReadDirectory)
        return { afterLink, afterRead, resolved }
      }),
      {
        cache: await warmCache({ detail: olderDetail }),
        repositories: [{ key: process.cwd(), team: "OLD", teamId: teamUuid }],
        terminal: fakeTerminal([]),
      },
    )

    expect(result.afterLink).toEqual(Option.some({ team: "RAT", teamId: teamId(teamUuid) }))
    expect(result.afterRead).toEqual(Option.some({ team: "RAT", teamId: teamId(teamUuid) }))
    expect(result.resolved.team?.detail.key).toBe("RAT")
  })

  test("treats a cached team with a corrupt id as a miss", async () => {
    const fake = makeFakeLinear(seed)
    const corruptDetail = Option.getOrThrow(
      Schema.decodeOption(TeamDetail)({
        ...detail,
        id: "corrupt-id",
      }),
    )
    const result = await runContext(
      fake,
      Effect.gen(function* readCorruptCache() {
        const context = yield* ContextResolver
        const repoConfig = yield* RepoConfigService
        const resolved = yield* context.resolve({})
        const directory = yield* currentDirectory
        const stored = yield* repoConfig.read(directory)
        return { resolved, stored }
      }),
      {
        cache: await warmCache({ detail: corruptDetail }),
        repositories: [{ key: process.cwd(), team: "RAT", teamId: teamUuid }],
      },
    )

    expect(fake.requests.length).toBeGreaterThan(0)
    expect(result.stored).toEqual(Option.some({ team: "RAT", teamId: teamId(teamUuid) }))
    expect(result.resolved.team?.detail.key).toBe("RAT")
  })

  test("invalidates the env profile when a workspace is linked", async () => {
    const fake = makeFakeLinear(seed)
    const olderDetail = Option.getOrThrow(
      Schema.decodeOption(TeamDetail)({
        ...detail,
        key: "OLD",
      }),
    )
    const fetchedAt = await now()
    const result = await runContext(
      fake,
      Effect.gen(function* relinkInWorkspace() {
        const link = yield* LinkService
        const context = yield* ContextResolver
        const repoConfig = yield* RepoConfigService
        yield* link.link({
          team: Option.some("RAT"),
          project: Option.none(),
          workspace: Option.some("work"),
          create: false,
          name: Option.none(),
          timezone: Option.none(),
        })
        const resolved = yield* context.resolve({})
        const directory = yield* currentDirectory
        const stored = yield* repoConfig.read(directory)
        return { resolved, stored }
      }),
      {
        cache: {
          teams: [
            {
              credential: cacheCredential("test-key"),
              teamId: teamId(teamUuid),
              detail: olderDetail,
              fetchedAt,
            },
            {
              credential: cacheCredential("work-key", "work"),
              teamId: teamId(teamUuid),
              detail: olderDetail,
              fetchedAt,
            },
          ],
        },
        env: { HOME: "/home/test", LINEAR_API_KEY: "test-key" },
        profiles: [{ name: "work", apiKey: "work-key", isDefault: true }],
        repositories: [{ key: process.cwd(), team: "OLD", teamId: teamUuid, workspace: "work" }],
        terminal: fakeTerminal([]),
      },
    )

    expect(result.stored).toEqual(
      Option.some({ team: "RAT", teamId: teamId(teamUuid), workspace: "work" }),
    )
    expect(result.resolved.team?.detail.key).toBe("RAT")
  })

  test("uses the team UUID stored by link", async () => {
    const fake = makeFakeLinear(seed)
    const result = await runContext(
      fake,
      Effect.gen(function* readWarm() {
        const context = yield* ContextResolver
        return yield* context.resolve({})
      }),
      { cache: await warmCache({}) },
    )

    expect(fake.requests).toHaveLength(0)
    expect(result.team?.detail.id).toBe(detail.id)
    expect(result.team?.detail.key).toBe(team.key)
  })
})
