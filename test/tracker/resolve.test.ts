import type { TestAppServices } from "@test/app"
import type { MemorySeed, MemoryTeam } from "@test/fake-linear/gateway/model"
import type { RepositorySeed } from "@test/fixtures/database"

import { runTest } from "@test/app"
import { makeMemoryGateway } from "@test/fake-linear/gateway/memory"
import { defaultPriorities, defaultViewer } from "@test/fake-linear/model"
import { summaryNode } from "@test/issue-fixtures"
import { describe, expect, test } from "bun:test"
import { Effect, Option, Schema } from "effect"

import type { LinearGatewayShape } from "@/linear/gateway"

import { ContextResolver } from "@/context/resolve"
import { issueId, labelId, teamId, userId, workflowStateId } from "@/domain/id"
import { IssueSummaryNode } from "@/linear/decode/issue"
import { Viewer } from "@/linear/decode/viewer"
import { LinearGateway } from "@/linear/gateway"
import { resolveAssignee } from "@/tracker/assignee"
import {
  requireTeamId,
  resolveIssueRef,
  resolveLabelName,
  resolveStateName,
} from "@/tracker/resolve"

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
  members: [
    {
      id: userId("5f0c1f2a-3b4c-4d5e-8f90-1234567890ab"),
      name: "Ada",
      displayName: "ada",
      email: "ada@example.com",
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
  issues: [
    {
      summary: Option.getOrThrow(
        Schema.decodeUnknownOption(IssueSummaryNode)(summaryNode("RAT-1")),
      ),
      description: null,
      team: { id: team.id, key: team.key, name: team.name },
    },
  ],
}

const repositories = [
  { key: process.cwd(), team: "RAT", teamId: "00000000-0000-0000-0000-000000000001" },
]
const env = { HOME: "/home/test", LINEAR_API_KEY: "test-key" }

const withLayer = <A, E>(
  gateway: LinearGatewayShape,
  effect: Effect.Effect<A, E, TestAppServices>,
  options: { readonly repositories?: readonly RepositorySeed[] } = {},
) =>
  runTest(
    {
      env,
      gateway,
      repositories: options.repositories ?? repositories,
    },
    effect,
  )

describe("tracker ref resolution", () => {
  test("resolves an identifier, a UUID and a Linear URL to the issue id", async () => {
    const gateway = makeMemoryGateway(seed)
    const result = await withLayer(
      gateway,
      Effect.gen(function* resolveRefs() {
        const linearGateway = yield* LinearGateway
        const identifier = yield* resolveIssueRef(linearGateway, "RAT-1")
        const uuid = yield* resolveIssueRef(linearGateway, "5f0c1f2a-3b4c-4d5e-8f90-1234567890ab")
        const url = yield* resolveIssueRef(
          linearGateway,
          "https://linear.app/utbetdix/issue/RAT-1/title",
        )
        return { identifier, url, uuid }
      }),
    )

    expect(String(result.identifier.ref)).toBe("RAT-1")
    expect(result.identifier.id).toBe(issueId("id-RAT-1"))
    expect(String(result.url.ref)).toBe("RAT-1")
    expect(result.url.id).toBe(issueId("id-RAT-1"))
    expect(String(result.uuid.ref)).toBe("5f0c1f2a-3b4c-4d5e-8f90-1234567890ab")
    expect(result.uuid.id).toBe(issueId("5f0c1f2a-3b4c-4d5e-8f90-1234567890ab"))
  })

  test("fails with not_found when the linked team is gone", async () => {
    const gateway = makeMemoryGateway(seed)
    const error = await withLayer(
      gateway,
      Effect.gen(function* resolveMissingTeam() {
        const resolver = yield* ContextResolver
        const context = yield* resolver.resolve({})
        return yield* Effect.flip(requireTeamId(context))
      }),
      { repositories: [{ key: process.cwd(), team: "GONE" }] },
    )

    expect(error._tag).toBe("TeamNotFoundError")
    if (error._tag === "TeamNotFoundError") {
      expect(error.key).toBe("GONE")
    }
  })

  test("resolves me and a user UUID as an assignee", async () => {
    const gateway = makeMemoryGateway(seed)
    const result = await withLayer(
      gateway,
      Effect.gen(function* resolveAssignees() {
        const resolver = yield* ContextResolver
        const linearGateway = yield* LinearGateway
        const context = yield* resolver.resolve({})
        const me = yield* resolveAssignee(
          { gateway: linearGateway, viewer: resolver.viewer(context) },
          "me",
        )
        const uuid = yield* resolveAssignee(
          { gateway: linearGateway, viewer: resolver.viewer(context) },
          "5f0c1f2a-3b4c-4d5e-8f90-1234567890ab",
        )
        return { me, uuid }
      }),
    )

    expect(result.me).toEqual({ _tag: "Me", id: viewer.id })
    expect(result.uuid).toEqual({
      _tag: "User",
      id: userId("5f0c1f2a-3b4c-4d5e-8f90-1234567890ab"),
    })
  })

  test("resolves none to no assignee", async () => {
    const gateway = makeMemoryGateway(seed)
    const result = await withLayer(
      gateway,
      Effect.gen(function* resolveNone() {
        const resolver = yield* ContextResolver
        const linearGateway = yield* LinearGateway
        const context = yield* resolver.resolve({})
        return yield* resolveAssignee(
          { gateway: linearGateway, viewer: resolver.viewer(context) },
          "none",
        )
      }),
    )

    expect(result).toEqual({ _tag: "None", id: null })
  })

  test("rejects an assignee that is not me, none or a user UUID", async () => {
    const gateway = makeMemoryGateway(seed)
    const error = await withLayer(
      gateway,
      Effect.gen(function* resolveAssigneeValue() {
        const resolver = yield* ContextResolver
        const linearGateway = yield* LinearGateway
        const context = yield* resolver.resolve({})
        return yield* Effect.flip(
          resolveAssignee({ gateway: linearGateway, viewer: resolver.viewer(context) }, "ada"),
        )
      }),
    )

    expect(error._tag).toBe("AssigneeInputError")
  })

  test("resolves a state name case-insensitively", async () => {
    const gateway = makeMemoryGateway(seed)
    const result = await withLayer(
      gateway,
      Effect.gen(function* resolveState() {
        const resolver = yield* ContextResolver
        const context = yield* resolver.resolve({})
        return yield* resolveStateName(resolver, context, "todo")
      }),
    )

    expect(result.name).toBe("Todo")
  })

  test("reports the valid state names after one refresh", async () => {
    const gateway = makeMemoryGateway(seed)
    const result = await withLayer(
      gateway,
      Effect.gen(function* resolveUnknownState() {
        const resolver = yield* ContextResolver
        const context = yield* resolver.resolve({})
        return yield* Effect.flip(resolveStateName(resolver, context, "Nope"))
      }),
    )

    expect(result._tag).toBe("ContextStateNotFoundError")
    if (result._tag === "ContextStateNotFoundError") {
      expect(result.valid).toEqual(["Todo", "Done"])
      expect(result.message).toContain("Valid states: Todo, Done.")
    }
  })

  test("resolves a label name case-insensitively and reports the valid labels", async () => {
    const gateway = makeMemoryGateway(seed)
    const result = await withLayer(
      gateway,
      Effect.gen(function* resolveLabels() {
        const resolver = yield* ContextResolver
        const context = yield* resolver.resolve({})
        const found = yield* resolveLabelName(resolver, context, "READY-FOR-AGENT")
        const error = yield* Effect.flip(resolveLabelName(resolver, context, "nope"))
        return { error, found }
      }),
    )

    expect(result.found.name).toBe("ready-for-agent")
    expect(result.error._tag).toBe("ContextLabelNotFoundError")
    if (result.error._tag === "ContextLabelNotFoundError") {
      expect(result.error.valid).toEqual(["ready-for-agent", "bug"])
    }
  })
})
