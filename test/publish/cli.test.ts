import type { MemoryIssue, MemorySeed } from "@test/fake-linear/gateway/model"
import type { RepositorySeed } from "@test/fixtures/database"

import { bugLabel, makeIssue, seed, seedWithMember, viewer } from "@test/apply/fixtures"
import { lastJson, lastJsonRecord, runIssueMemory } from "@test/cli-harness"
import { makeMemoryGateway } from "@test/fake-linear/gateway/memory"
import { describe, expect, test } from "bun:test"
import { Array as Arr, Option, Order, Schema, Stream } from "effect"

import type { LinearGatewayShape } from "@/linear/gateway"

import { issueId } from "@/domain/id"
import { JsonObject } from "@/domain/json"

const recordOf = (value: unknown): JsonObject =>
  Option.getOrThrow(Schema.decodeUnknownOption(JsonObject)(value))

const resultOf = (lines: readonly string[]): JsonObject =>
  recordOf(recordOf(lastJson(lines)).result)

const itemsOf = (lines: readonly string[], key: string): readonly JsonObject[] => {
  const value = recordOf(lastJson(lines))[key]
  return Arr.isArray(value) ? Arr.map(value, recordOf) : []
}

const textOf = (value: unknown): string => (typeof value === "string" ? value : "")

const BatchesDocument = Schema.Struct({ batches: Schema.Array(Schema.Array(Schema.String)) })

const batchesOf = (lines: readonly string[]): readonly (readonly string[])[] =>
  Option.getOrThrow(Schema.decodeUnknownOption(BatchesDocument)(lastJson(lines))).batches

const runPublish = async (
  seedValue: MemorySeed,
  gateway: LinearGatewayShape,
  document: unknown,
  extraArgs: readonly string[] = [],
  repositories?: readonly RepositorySeed[],
) => {
  const lines: string[] = []
  const exit = await runIssueMemory(
    seedValue,
    ["publish", "--file", "-", "--format", "json", ...extraArgs],
    lines,
    repositories,
    {
      gateway,
      stdio: { stdin: Stream.make(new TextEncoder().encode(JSON.stringify(document))) },
    },
  )
  return { exit, lines }
}

const readDoc = async (seedValue: MemorySeed, gateway: LinearGatewayShape, ref: string) => {
  const lines: string[] = []
  await runIssueMemory(
    seedValue,
    [ref, "--full", "--comments", "--format", "json"],
    lines,
    undefined,
    { gateway },
  )
  return recordOf(lastJson(lines))
}

const IssueRows = Schema.Array(Schema.Struct({ identifier: Schema.String }))

const issueIdentifiers = async (seedValue: MemorySeed, gateway: LinearGatewayShape) => {
  const lines: string[] = []
  await runIssueMemory(seedValue, ["list", "--all", "--format", "json"], lines, undefined, {
    gateway,
  })
  const issues = Option.getOrThrow(
    Schema.decodeUnknownOption(IssueRows)(lastJsonRecord(lines).issues),
  )
  return Arr.sort(
    Arr.map(issues, (issue) => issue.identifier),
    Order.String,
  )
}

const storedChild = (): MemoryIssue => {
  const issue = makeIssue({
    identifier: "RAT-42",
    title: "Stored title",
    priority: "high",
    state: { name: "In Progress", type: "started" },
    labels: [bugLabel],
  })
  return {
    ...issue,
    summary: {
      ...issue.summary,
      id: issueId("0d5b279e-f726-4470-a828-c8cdd4528abc"),
      parent: { id: issueId("issue-RAT-1"), identifier: "RAT-1", title: "The map" },
      assignee: viewer,
    },
  }
}

const retryDocument = (specBlocker: boolean) => ({
  team: "RAT",
  parent: "RAT-1",
  defaults: { priority: "medium", labels: ["ready-for-agent"], assignee: "me" },
  nodes: [
    {
      key: "spec",
      kind: "spec",
      title: "The spec",
      ...(specBlocker ? { blockedBy: ["client"] } : null),
    },
    { key: "client", kind: "ticket", title: "The client" },
    { key: "cache", kind: "ticket", title: "The cache", blockedBy: ["client"] },
  ],
})

const titleDocument = (title: string) => ({
  team: "RAT",
  parent: "RAT-1",
  nodes: [{ key: "task-a", kind: "task", title }],
})
describe("issue publish", () => {
  test("creates a parent, its children and their blocking edges", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines } = await runPublish(seedValue, gateway, {
      team: "RAT",
      parent: "RAT-1",
      defaults: { priority: "medium", labels: ["ready-for-agent"], assignee: "me" },
      nodes: [
        {
          key: "spec",
          kind: "spec",
          title: "The spec",
          body: "The spec body",
          priority: "high",
        },
        { key: "client", kind: "ticket", title: "The client", body: "Client body" },
        {
          key: "cache",
          kind: "ticket",
          title: "The cache",
          body: "Cache body",
          blockedBy: ["client"],
        },
      ],
    })

    const result = resultOf(lines)
    expect(result).toMatchObject({
      action: "publish",
      status: "updated",
      dryRun: false,
      snapshot: "2026-01-03T00:00:00.000Z",
    })
    const changed = Option.getOrThrow(
      Schema.decodeUnknownOption(Schema.Array(Schema.String))(result.changed),
    )
    for (const expected of ["node:spec", "node:client", "node:cache", "edge:cache:client"]) {
      expect(changed).toContainEqual(expected)
    }
    const nodes = itemsOf(lines, "nodes")
    expect(nodes).toHaveLength(3)
    expect(
      Arr.sort(
        Arr.map(nodes, (node) => `${textOf(node.key)}:${textOf(node.kind)}:${textOf(node.action)}`),
        Order.String,
      ),
    ).toEqual(
      Arr.sort(
        ["spec:spec:created", "client:ticket:created", "cache:ticket:created"],
        Order.String,
      ),
    )
    expect(Arr.every(nodes, (node) => typeof node.identifier === "string")).toBe(true)
    expect(itemsOf(lines, "edges")).toEqual([
      expect.objectContaining({ from: "client", to: "cache", action: "created" }),
    ])

    const spec = Option.getOrUndefined(Arr.findFirst(nodes, (node) => node.key === "spec"))
    const client = Option.getOrUndefined(Arr.findFirst(nodes, (node) => node.key === "client"))
    const cache = Option.getOrUndefined(Arr.findFirst(nodes, (node) => node.key === "cache"))
    expect(spec?.identifier).toBeDefined()
    expect(client?.identifier).toBeDefined()
    expect(cache?.identifier).toBeDefined()
    expect(spec).toMatchObject({
      priority: "high",
      state: "Todo",
      assignee: viewer.id,
      labels: ["ready-for-agent"],
      body: "The spec body",
    })
    expect(client).toMatchObject({
      priority: "medium",
      state: "Todo",
      assignee: viewer.id,
      labels: ["ready-for-agent"],
      body: "Client body",
    })

    const specDoc = await readDoc(seedValue, gateway, textOf(spec?.identifier))
    expect(recordOf(specDoc.parent)).toMatchObject({ identifier: "RAT-1" })
    expect(recordOf(specDoc.state)).toMatchObject({ name: "Todo", type: "unstarted" })
    expect(recordOf(specDoc.assignee)).toMatchObject({ id: viewer.id })
    expect(specDoc.priority).toBe("high")
    expect(specDoc.labels).toEqual([expect.objectContaining({ name: "ready-for-agent" })])

    const cacheDoc = await readDoc(seedValue, gateway, textOf(cache?.identifier))
    expect(recordOf(cacheDoc.parent)).toMatchObject({ identifier: "RAT-1" })
    expect(cacheDoc.priority).toBe("medium")
    expect(cacheDoc.blockedBy).toEqual([
      expect.objectContaining({ identifier: client?.identifier }),
    ])

    const parentDoc = await readDoc(seedValue, gateway, "RAT-1")
    const children = Arr.isArray(parentDoc.children) ? Arr.map(parentDoc.children, recordOf) : []
    expect(
      Arr.sort(
        Arr.map(children, (child) => textOf(child.identifier)),
        Order.String,
      ),
    ).toEqual(
      Arr.sort(
        Arr.map([spec?.identifier, client?.identifier, cache?.identifier], String),
        Order.String,
      ),
    )
  })

  test("two children published in separate calls create two issues", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines: first } = await runPublish(seedValue, gateway, {
      team: "RAT",
      parent: "RAT-1",
      nodes: [{ key: "task-a", kind: "task", title: "First child" }],
    })
    const { lines: second } = await runPublish(seedValue, gateway, {
      team: "RAT",
      parent: "RAT-1",
      nodes: [{ key: "task-b", kind: "task", title: "Second child" }],
    })

    const firstNode = itemsOf(first, "nodes")[0]
    const secondNode = itemsOf(second, "nodes")[0]
    expect(firstNode?.action).toBe("created")
    expect(secondNode?.action).toBe("created")
    expect(firstNode?.identifier).toBeDefined()
    expect(secondNode?.identifier).toBeDefined()
    expect(firstNode?.identifier).not.toBe(secondNode?.identifier)

    const firstDoc = await readDoc(seedValue, gateway, textOf(firstNode?.identifier))
    const secondDoc = await readDoc(seedValue, gateway, textOf(secondNode?.identifier))
    expect(recordOf(firstDoc.parent)).toMatchObject({ identifier: "RAT-1" })
    expect(recordOf(secondDoc.parent)).toMatchObject({ identifier: "RAT-1" })
  })

  test("a child names a parent created in the same call", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines } = await runPublish(seedValue, gateway, {
      team: "RAT",
      defaults: { assignee: "me" },
      nodes: [
        { key: "epic", kind: "spec", title: "The epic" },
        { key: "ticket", kind: "ticket", title: "The ticket", parent: "epic" },
        {
          key: "follow",
          kind: "ticket",
          title: "The follow-up",
          parent: "epic",
          blockedBy: ["ticket"],
        },
      ],
    })

    const nodes = itemsOf(lines, "nodes")
    const epic = Option.getOrUndefined(Arr.findFirst(nodes, (node) => node.key === "epic"))
    const ticket = Option.getOrUndefined(Arr.findFirst(nodes, (node) => node.key === "ticket"))
    const follow = Option.getOrUndefined(Arr.findFirst(nodes, (node) => node.key === "follow"))
    expect(resultOf(lines)).toMatchObject({ status: "updated" })
    expect(epic?.parent).toBeNull()
    expect(ticket?.parent).toBe("epic")
    expect(follow?.parent).toBe("epic")

    const ticketDoc = await readDoc(seedValue, gateway, textOf(ticket?.identifier))
    expect(recordOf(ticketDoc.parent)).toMatchObject({ identifier: epic?.identifier })
    const followDoc = await readDoc(seedValue, gateway, textOf(follow?.identifier))
    expect(recordOf(followDoc.parent)).toMatchObject({ identifier: epic?.identifier })
    expect(followDoc.blockedBy).toEqual([
      expect.objectContaining({ identifier: ticket?.identifier }),
    ])
  })

  test("a node parent and a blocker may name existing issue references", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines } = await runPublish(seedValue, gateway, {
      team: "RAT",
      nodes: [
        {
          key: "ticket",
          kind: "ticket",
          title: "The ticket",
          parent: "RAT-1",
          blockedBy: ["RAT-9"],
        },
      ],
    })

    expect(resultOf(lines)).toMatchObject({ status: "updated", snapshot: null })
    const ticket = itemsOf(lines, "nodes")[0]
    expect(ticket?.parent).toBe("RAT-1")
    expect(itemsOf(lines, "edges")).toEqual([
      expect.objectContaining({ from: "RAT-9", to: "ticket", action: "created" }),
    ])
    const ticketDoc = await readDoc(seedValue, gateway, textOf(ticket?.identifier))
    expect(recordOf(ticketDoc.parent)).toMatchObject({ identifier: "RAT-1" })
    expect(ticketDoc.blockedBy).toEqual([expect.objectContaining({ identifier: "RAT-9" })])
  })

  test("a retry reuses the nodes and adds only the missing edge", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines: first } = await runPublish(seedValue, gateway, retryDocument(false))
    const firstIdentifiers = new Map(
      Arr.map(itemsOf(first, "nodes"), (node) => [node.key, node.identifier]),
    )
    const { lines: second } = await runPublish(seedValue, gateway, retryDocument(true))
    expect(resultOf(second)).toMatchObject({ status: "updated", changed: ["edge:spec:client"] })
    expect(
      Arr.sort(
        Arr.map(itemsOf(second, "nodes"), (node) => `${textOf(node.key)}:${textOf(node.action)}`),
        Order.String,
      ),
    ).toEqual(Arr.sort(["spec:reused", "client:reused", "cache:reused"], Order.String))
    expect(
      new Map(Arr.map(itemsOf(second, "nodes"), (node) => [node.key, node.identifier])),
    ).toEqual(firstIdentifiers)
    expect(
      Arr.sort(
        Arr.map(
          itemsOf(second, "edges"),
          (edge) => `${textOf(edge.from)}->${textOf(edge.to)}:${textOf(edge.action)}`,
        ),
        Order.String,
      ),
    ).toEqual(Arr.sort(["client->cache:skipped", "client->spec:created"], Order.String))

    const actions = Option.getOrThrow(
      Schema.decodeUnknownOption(
        Schema.Array(
          Schema.Struct({ action: Schema.String, target: Schema.String, status: Schema.String }),
        ),
      )(resultOf(second).actions),
    )
    expect(actions).toContainEqual({ action: "reuse", target: "spec", status: "skipped" })

    const { lines: third } = await runPublish(seedValue, gateway, retryDocument(true))
    expect(resultOf(third)).toMatchObject({ status: "skipped", changed: [] })
  })

  test("a reused node reports the stored values", async () => {
    const seedValue = seed({ issues: [storedChild()] })
    const gateway = makeMemoryGateway(seedValue)
    const { lines } = await runPublish(seedValue, gateway, {
      team: "RAT",
      parent: "RAT-1",
      defaults: { priority: "high", labels: ["bug"], assignee: "me" },
      nodes: [{ key: "spec", kind: "task", title: "Stored title" }],
    })

    expect(resultOf(lines)).toMatchObject({ status: "skipped", changed: [], warning: null })
    expect(itemsOf(lines, "nodes")).toEqual([
      expect.objectContaining({
        key: "spec",
        kind: null,
        title: "Stored title",
        identifier: "RAT-42",
        parent: "RAT-1",
        labels: ["bug"],
        priority: "high",
        state: "In Progress",
        assignee: viewer.id,
        changed: false,
        changes: [],
        action: "reused",
      }),
    ])
  })

  test("a retry with a repo default label reports no label change", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const repositories = [
      {
        key: process.cwd(),
        team: "RAT",
        teamId: "00000000-0000-0000-0000-000000000001",
        defaultLabels: ["ready-for-agent"],
      },
    ]

    const { lines: first } = await runPublish(
      seedValue,
      gateway,
      titleDocument("Original title"),
      [],
      repositories,
    )
    expect(resultOf(first)).toMatchObject({ status: "updated" })
    const { lines: second } = await runPublish(
      seedValue,
      gateway,
      titleDocument("Original title"),
      [],
      repositories,
    )
    expect(resultOf(second)).toMatchObject({ status: "skipped", warning: null })
    expect(itemsOf(second, "nodes")).toEqual([
      expect.objectContaining({
        key: "task-a",
        labels: ["ready-for-agent"],
        changed: false,
        changes: [],
        action: "reused",
      }),
    ])
  })

  test("a changed title on reuse is reported as changed", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)

    const { lines: first } = await runPublish(seedValue, gateway, titleDocument("Original title"))
    expect(resultOf(first)).toMatchObject({ status: "updated", warning: null })
    const { lines: second, exit: secondExit } = await runPublish(
      seedValue,
      gateway,
      titleDocument("Changed title"),
    )
    const result = resultOf(second)
    expect(secondExit.code).toBe(0)
    expect(result).toMatchObject({
      status: "skipped",
      changed: [],
      warning:
        "The reused node task-a (title) differs from the document. The stored values are kept. Use a new key to publish a changed node, or run `rata issue apply` to change the issue.",
    })
    expect(itemsOf(second, "nodes")).toEqual([
      expect.objectContaining({
        key: "task-a",
        kind: null,
        title: "Original title",
        changed: true,
        changes: ["title"],
        action: "reused",
      }),
    ])
  })

  test("a dry run returns the plan and writes nothing", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines } = await runPublish(
      seedValue,
      gateway,
      {
        team: "RAT",
        parent: "RAT-1",
        defaults: { priority: "medium", labels: ["ready-for-agent"], assignee: "me" },
        nodes: [
          { key: "spec", kind: "spec", title: "The spec" },
          { key: "client", kind: "ticket", title: "The client", blockedBy: ["spec"] },
        ],
      },
      ["--dry-run"],
    )

    expect(resultOf(lines)).toMatchObject({ status: "updated", dryRun: true })
    expect(lastJson(lines)).toMatchObject({
      order: ["spec", "client"],
      batches: [["spec", "client"]],
    })
    expect(itemsOf(lines, "nodes")).toEqual([
      expect.objectContaining({
        key: "spec",
        action: "create",
        identifier: null,
        priority: "medium",
        state: null,
        assignee: "me",
        labels: ["ready-for-agent"],
        body: null,
      }),
      expect.objectContaining({
        key: "client",
        action: "create",
        identifier: null,
        priority: "medium",
        state: null,
        assignee: "me",
        labels: ["ready-for-agent"],
        body: null,
      }),
    ])
    expect(itemsOf(lines, "edges")).toEqual([
      expect.objectContaining({ from: "spec", to: "client", action: "create" }),
    ])
    expect(resultOf(lines).changed).toEqual(["node:spec", "node:client", "edge:client:spec"])

    const parentDoc = await readDoc(seedValue, gateway, "RAT-1")
    expect(parentDoc.children).toEqual([])
  })

  test("a cycle and a missing key fail before the first write", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)

    const { lines: cycle, exit } = await runPublish(seedValue, gateway, {
      team: "RAT",
      nodes: [
        { key: "a", kind: "ticket", title: "A", parent: "b" },
        { key: "b", kind: "ticket", title: "B", parent: "a" },
      ],
    })
    expect(exit.code).toBe(2)
    expect(lastJson(cycle)).toMatchObject({ error: { code: "validation" } })
    expect(await issueIdentifiers(seedValue, gateway)).toEqual([
      "RAT-1",
      "RAT-2",
      "RAT-3",
      "RAT-4",
      "RAT-9",
    ])
    expect((await readDoc(seedValue, gateway, "RAT-1")).children).toEqual([])

    const { lines: missing, exit: missingExit } = await runPublish(seedValue, gateway, {
      team: "RAT",
      nodes: [{ key: "a", kind: "ticket", title: "A", blockedBy: ["missing"] }],
    })
    expect(missingExit.code).toBe(2)
    expect(lastJson(missing)).toMatchObject({ error: { code: "validation" } })
    expect(await issueIdentifiers(seedValue, gateway)).toEqual([
      "RAT-1",
      "RAT-2",
      "RAT-3",
      "RAT-4",
      "RAT-9",
    ])
    expect((await readDoc(seedValue, gateway, "RAT-1")).children).toEqual([])
  })

  test("a partial edge failure reports the created nodes and the failed edge", async () => {
    const seedValue = seed({ failOn: ["mutation IssueRelationCreate"] })
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runPublish(seedValue, gateway, {
      team: "RAT",
      parent: "RAT-1",
      defaults: { priority: "medium", labels: ["ready-for-agent"], assignee: "me" },
      nodes: [
        { key: "spec", kind: "spec", title: "The spec" },
        { key: "client", kind: "ticket", title: "The client", blockedBy: ["spec"] },
      ],
    })

    const result = resultOf(lines)
    expect(result).toMatchObject({
      status: "failed",
      dryRun: false,
      failed: { action: "link", target: "client <- spec", status: "failed" },
      error: { code: "internal" },
    })
    expect(result.changed).toEqual(["node:spec", "node:client"])
    expect(itemsOf(lines, "nodes")).toEqual([
      expect.objectContaining({ key: "spec", action: "created" }),
      expect.objectContaining({ key: "client", action: "created" }),
    ])
    expect(itemsOf(lines, "edges")).toEqual([
      expect.objectContaining({ from: "spec", to: "client", action: "failed" }),
    ])
    expect(exit.code).toBe(1)

    const spec = Option.getOrUndefined(
      Arr.findFirst(itemsOf(lines, "nodes"), (node) => node.key === "spec"),
    )
    const specDoc = await readDoc(seedValue, gateway, textOf(spec?.identifier))
    expect(recordOf(specDoc.parent)).toMatchObject({ identifier: "RAT-1" })
  })

  test("a partial batch response keeps created nodes and fails only the missing node", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway({ ...seedValue, omitBatchTitles: ["The client"] })
    const { lines, exit } = await runPublish(seedValue, gateway, {
      team: "RAT",
      parent: "RAT-1",
      nodes: [
        { key: "client", kind: "ticket", title: "The client" },
        { key: "spec", kind: "spec", title: "The spec", blockedBy: ["RAT-9"] },
      ],
    })

    const result = resultOf(lines)
    expect(exit.code).toBe(1)
    expect(result).toMatchObject({
      status: "failed",
      dryRun: false,
      changed: ["node:spec"],
      failed: { action: "create", target: "client", status: "failed" },
      error: { code: "internal" },
    })
    expect(result.actions).toEqual([
      expect.objectContaining({ action: "create", target: "spec", status: "updated" }),
    ])
    expect(itemsOf(lines, "nodes")).toEqual([
      expect.objectContaining({ key: "client", action: "failed", identifier: null }),
      expect.objectContaining({ key: "spec", action: "created" }),
    ])
    expect(itemsOf(lines, "edges")).toEqual([
      expect.objectContaining({ from: "RAT-9", to: "spec", action: "pending" }),
    ])

    const spec = Option.getOrUndefined(
      Arr.findFirst(itemsOf(lines, "nodes"), (node) => node.key === "spec"),
    )
    const specDoc = await readDoc(seedValue, gateway, textOf(spec?.identifier))
    expect(recordOf(specDoc.parent)).toMatchObject({ identifier: "RAT-1" })
  })

  test("a failed batch reports the failed nodes and no created nodes", async () => {
    const seedValue = seed({ failOn: ["mutation IssueBatchCreate"] })
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runPublish(seedValue, gateway, {
      team: "RAT",
      parent: "RAT-1",
      nodes: [
        { key: "spec", kind: "spec", title: "The spec" },
        { key: "client", kind: "ticket", title: "The client", blockedBy: ["spec"] },
      ],
    })

    const result = resultOf(lines)
    expect(result).toMatchObject({
      status: "failed",
      changed: [],
      failed: { action: "create", target: "spec, client", status: "failed" },
      error: { code: "internal" },
    })
    expect(result.actions).toEqual([])
    expect(itemsOf(lines, "nodes")).toEqual([
      expect.objectContaining({ key: "spec", action: "failed", identifier: null }),
      expect.objectContaining({ key: "client", action: "failed", identifier: null }),
    ])
    expect(itemsOf(lines, "edges")).toEqual([
      expect.objectContaining({ from: "spec", to: "client", action: "pending" }),
    ])
    expect(exit.code).toBe(1)
  })

  test("rejects an invalid assignee before the first write", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runPublish(seedValue, gateway, {
      team: "RAT",
      parent: "RAT-1",
      defaults: { assignee: "alice" },
      nodes: [{ key: "task-a", kind: "ticket", title: "Task A" }],
    })

    expect(exit.code).toBe(2)
    expect(lastJson(lines)).toMatchObject({ error: { code: "validation" } })
    expect((await readDoc(seedValue, gateway, "RAT-1")).children).toEqual([])
  })

  test("rejects an unknown assignee UUID before the first write", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runPublish(seedValue, gateway, {
      team: "RAT",
      parent: "RAT-1",
      defaults: { assignee: "00000000-0000-4000-8000-000000000000" },
      nodes: [{ key: "task-a", kind: "ticket", title: "Task A" }],
    })

    expect(exit.code).toBe(3)
    expect(lastJson(lines)).toMatchObject({ error: { code: "not_found" } })
    expect((await readDoc(seedValue, gateway, "RAT-1")).children).toEqual([])
  })

  test("assigns a user UUID after checking the member exists", async () => {
    const memberId = "5f0c1f2a-3b4c-4d5e-8f90-1234567890ab"
    const seedValue = seedWithMember(memberId)
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runPublish(seedValue, gateway, {
      team: "RAT",
      parent: "RAT-1",
      defaults: { assignee: memberId },
      nodes: [{ key: "task-a", kind: "ticket", title: "Task A" }],
    })

    const task = itemsOf(lines, "nodes")[0]
    expect(exit.code).toBe(0)
    expect(task).toMatchObject({ assignee: memberId })
    expect(
      recordOf((await readDoc(seedValue, gateway, textOf(task?.identifier))).assignee),
    ).toMatchObject({ id: memberId })
  })

  test("clears the assignee with none", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runPublish(seedValue, gateway, {
      team: "RAT",
      parent: "RAT-1",
      defaults: { assignee: "me" },
      nodes: [{ key: "task-a", kind: "ticket", title: "Task A", assignee: "none" }],
    })

    const task = itemsOf(lines, "nodes")[0]
    expect(exit.code).toBe(0)
    expect(task?.assignee).toBeNull()
  })

  test("creates at most fifty nodes per batch", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines } = await runPublish(seedValue, gateway, {
      team: "RAT",
      nodes: Array.from({ length: 51 }, (_, index) => ({
        key: `node-${index}`,
        kind: "ticket",
        title: `Node ${index}`,
      })),
    })

    expect(Arr.map(batchesOf(lines), (batch) => batch.length)).toEqual([50, 1])
    expect(batchesOf(lines)[1]).toEqual(["node-50"])
    expect(itemsOf(lines, "nodes")).toHaveLength(51)
    expect(Arr.every(itemsOf(lines, "nodes"), (node) => node.action === "created")).toBe(true)
  })
})
