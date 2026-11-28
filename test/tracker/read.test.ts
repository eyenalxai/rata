import type { TestAppServices } from "@test/app"
import type { MemoryIssue, MemorySeed, MemoryTeam } from "@test/fake-linear/gateway/model"

import { runTest } from "@test/app"
import { makeMemoryGateway } from "@test/fake-linear/gateway/memory"
import { defaultPriorities, defaultViewer } from "@test/fake-linear/model"
import { summaryNode } from "@test/issue-fixtures"
import { describe, expect, test } from "bun:test"
import { Effect, Option, Schema } from "effect"

import type { LinearGatewayShape } from "@/linear/gateway"

import { resolveIssueContext } from "@/cli/issue/context"
import { ContextResolver } from "@/context/resolve"
import { labelId, teamId, workflowStateId } from "@/domain/id"
import { IssueSummaryNode } from "@/linear/decode/issue"
import { Viewer } from "@/linear/decode/viewer"
import { IssueReader } from "@/tracker/read"

const viewer = Option.getOrThrow(Schema.decodeOption(Viewer)(defaultViewer))

const team: MemoryTeam = {
  id: teamId("00000000-0000-0000-0000-000000000001"),
  key: "RAT",
  name: "Rata",
  timezone: "America/Los_Angeles",
  states: [
    { id: workflowStateId("s-todo"), name: "Todo", type: "unstarted", position: 1 },
    { id: workflowStateId("s-done"), name: "Done", type: "completed", position: 2 },
  ],
  labels: [
    { id: labelId("l1"), name: "ready-for-agent", color: "#111111", scope: "team" },
    { id: labelId("l2"), name: "bug", color: "#EB5757", scope: "workspace" },
  ],
  members: [],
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

const issue = (identifier: string, owner: MemoryTeam): MemoryIssue => ({
  summary: Option.getOrThrow(Schema.decodeUnknownOption(IssueSummaryNode)(summaryNode(identifier))),
  description: `Body ${identifier}`,
  team: { id: owner.id, key: owner.key, name: owner.name },
})

const seed: MemorySeed = {
  viewer,
  teams: [team, otherTeam],
  labels: [],
  issues: [issue("RAT-1", team), issue("RAT-2", team), issue("OPS-1", otherTeam)],
}

const repositories = [
  { key: process.cwd(), team: "RAT", teamId: "00000000-0000-0000-0000-000000000001" },
]
const env = { HOME: "/home/test", LINEAR_API_KEY: "test-key" }

const program = <A, E>(
  gateway: LinearGatewayShape,
  effect: Effect.Effect<A, E, TestAppServices>,
  errors?: string[],
) =>
  runTest(
    { env, gateway, repositories },
    effect,
    errors === undefined ? undefined : { lines: [], errors },
  )

describe("IssueReader", () => {
  test("reads a list, a search and a working set from the context", async () => {
    const result = await program(
      makeMemoryGateway(seed),
      Effect.gen(function* readIssues() {
        const resolver = yield* ContextResolver
        const reader = yield* IssueReader
        const context = yield* resolver.resolve({})
        const list = yield* reader.list(context, { after: null, limit: 50 })
        const workingSet = yield* reader.workingSet(["RAT-1"], {
          comments: false,
          mode: "working",
        })
        const search = yield* reader.search(context, "Body", { after: null, limit: 10 })
        return { list, search, workingSet }
      }),
    )

    expect(result.list.issues.map((row) => row.identifier)).toEqual(["RAT-1", "RAT-2"])
    expect(result.workingSet.items[0]?.identifier).toBe("RAT-1")
    const item = result.workingSet.items[0]
    expect(item !== undefined && "description" in item ? item.description : undefined).toBe(
      "Body RAT-1",
    )
    expect(result.search.issues.map((row) => row.identifier)).toEqual(["RAT-1", "RAT-2"])
  })

  test("uses an explicit team context for the list and search", async () => {
    const result = await program(
      makeMemoryGateway(seed),
      Effect.gen(function* readOtherTeam() {
        const resolver = yield* ContextResolver
        const reader = yield* IssueReader
        const context = yield* resolver.resolve({ team: "OPS" })
        const list = yield* reader.list(context, { after: null, limit: 50 })
        const search = yield* reader.search(context, "Body", { after: null, limit: 10 })
        return { list, search }
      }),
    )

    expect(result.list.issues.map((row) => row.identifier)).toEqual(["OPS-1"])
    expect(result.search.issues.map((row) => row.identifier)).toEqual(["OPS-1"])
  })

  test("list prints the stale-link warning", async () => {
    const errors: string[] = []
    await runTest(
      {
        env,
        gateway: makeMemoryGateway(seed),
        repositories: [
          { key: process.cwd(), team: "OLD", teamId: "00000000-0000-0000-0000-000000000001" },
        ],
      },
      Effect.gen(function* listStale() {
        const reader = yield* IssueReader
        const context = yield* resolveIssueContext({ viewer: false })
        yield* reader.list(context, { after: null, limit: 50 })
      }),
      { lines: [], errors },
    )

    expect(errors).toEqual(["warning: The stored team key OLD is stale. Repaired the link to RAT."])
  })
})
