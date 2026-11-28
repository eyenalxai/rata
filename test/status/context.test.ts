import { runTest } from "@test/app"
import { rootProgram } from "@test/cli-harness"
import { makeFakeLinear } from "@test/fake-linear"
import { defaultViewer } from "@test/fake-linear/model"
import { lastJson, now, profiles, runStatus, team } from "@test/fixtures/status"
import { describe, expect, test } from "bun:test"
import { Effect, Option, Schema } from "effect"

import { statusCommand } from "@/cli/registry"
import { Auth } from "@/config/auth"
import { RepoConfigService } from "@/config/repo"
import { RepositoryIdentity } from "@/config/repo-identity"
import { hashApiKey } from "@/context/key-hash"
import { TeamDetail } from "@/linear/decode/team"
import { Viewer } from "@/linear/decode/viewer"

const cachedDetail: TeamDetail = Option.getOrThrow(
  Schema.decodeOption(TeamDetail)({
    id: "00000000-0000-0000-0000-000000000001",
    key: "RAT",
    name: "Rata",
    timezone: "America/Los_Angeles",
    states: [],
    labels: [],
    members: [],
    priorities: [],
  }),
)

const cachedViewer = Option.getOrThrow(Schema.decodeOption(Viewer)(defaultViewer))

describe("status context", () => {
  test("serves a warm read from SQLite without a Linear request", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    const requests = await runTest(
      {
        http: fake.handler,
        profiles,
        repositories: [{ key: process.cwd(), teamId: "00000000-0000-0000-0000-000000000001" }],
        stdio: {
          args: Effect.succeed(["--format", "json"]),
          stdoutIsTerminal: Effect.succeed(true),
        },
      },
      Effect.gen(function* runTwice() {
        yield* rootProgram(statusCommand)
        const afterFirst = fake.requests.length
        yield* rootProgram(statusCommand)
        return { afterFirst, afterSecond: fake.requests.length }
      }),
      { lines },
    )

    expect(requests.afterFirst).toBeGreaterThan(0)
    expect(requests.afterSecond).toBe(requests.afterFirst)
    expect(lastJson(lines)).toMatchObject({
      team: { id: "00000000-0000-0000-0000-000000000001", key: "RAT", name: "Rata" },
      cache: { ageSeconds: 0 },
      states: [],
      labels: [],
    })
  })

  test("reports the repaired team when the stored UUID is stale", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    const staleUuid = "11111111-1111-1111-1111-111111111111"
    await runStatus(fake.handler, ["--format", "json"], lines, {
      profiles,
      repositories: [{ key: process.cwd(), team: "RAT", teamId: staleUuid, project: "rata" }],
    })

    expect(lastJson(lines)).toMatchObject({
      team: { id: "00000000-0000-0000-0000-000000000001", key: "RAT", name: "Rata" },
      project: "rata",
      warning: `The stored team id ${staleUuid} is stale. Repaired the link to RAT.`,
    })
  })

  test("returns non-empty states and labels", async () => {
    const fake = makeFakeLinear({
      teams: [
        {
          ...team,
          states: [{ id: "state-todo", name: "Todo", type: "unstarted", position: 1 }],
        },
      ],
      labels: [
        {
          id: "label-bug",
          name: "bug",
          color: "#EB5757",
          teamId: "00000000-0000-0000-0000-000000000001",
        },
      ],
    })
    const lines: string[] = []
    await runStatus(fake.handler, ["--format", "json"], lines, {
      profiles,
      repositories: [{ key: process.cwd(), teamId: "00000000-0000-0000-0000-000000000001" }],
    })

    expect(lastJson(lines)).toMatchObject({
      states: [{ id: "state-todo", name: "Todo", type: "unstarted", position: 1 }],
      labels: [{ id: "label-bug", name: "bug", color: "#EB5757", scope: "team" }],
    })
  })

  test("runs from one resolved context without reading auth, the repository or config again", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    const program = Effect.gen(function* forbidStatusReads() {
      const auth = yield* Auth
      const repoConfig = yield* RepoConfigService
      const identity = yield* RepositoryIdentity
      return yield* rootProgram(statusCommand).pipe(
        Effect.provideService(Auth, Auth.of({ ...auth, require: Effect.die("status read auth") })),
        Effect.provideService(
          RepoConfigService,
          RepoConfigService.of({
            ...repoConfig,
            read: () => Effect.die("status read repository config"),
          }),
        ),
        Effect.provideService(
          RepositoryIdentity,
          RepositoryIdentity.of({
            ...identity,
            locate: () => Effect.die("status read repository identity"),
          }),
        ),
      )
    })
    await runTest(
      {
        http: fake.handler,
        profiles,
        repositories: [{ key: process.cwd(), teamId: "00000000-0000-0000-0000-000000000001" }],
        stdio: {
          args: Effect.succeed(["--format", "json"]),
          stdoutIsTerminal: Effect.succeed(true),
        },
      },
      program,
      { lines },
    )

    expect(lastJson(lines)).toMatchObject({
      repository: { root: process.cwd(), linked: true },
      team: { id: "00000000-0000-0000-0000-000000000001", key: "RAT", name: "Rata" },
    })
  })

  test("reads Linear and updates the cache when --refresh is passed", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    const keyHash = hashApiKey("test-key")
    const fetchedAt = await now()
    await runStatus(fake.handler, ["--format", "json", "--refresh"], lines, {
      repositories: [{ key: process.cwd(), teamId: "00000000-0000-0000-0000-000000000001" }],
      cache: {
        teams: [
          {
            profile: "env",
            teamId: "00000000-0000-0000-0000-000000000001",
            keyHash,
            detail: cachedDetail,
            fetchedAt,
          },
        ],
        viewers: [{ profile: "env", keyHash, viewer: cachedViewer, fetchedAt }],
      },
    })

    expect(fake.requests.length).toBeGreaterThan(0)
    expect(lastJson(lines)).toMatchObject({
      team: { id: "00000000-0000-0000-0000-000000000001", key: "RAT", name: "Rata" },
      cache: { ageSeconds: 0 },
    })
  })
})
