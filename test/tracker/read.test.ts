import type { MemoryIssue, MemorySeed, MemoryTeam } from "@test/fake-linear/gateway/model"

import { lastJsonRecord, runIssueMemory } from "@test/cli-harness"
import { defaultPriorities, defaultViewer } from "@test/fake-linear/model"
import { summaryNode } from "@test/issue-fixtures"
import { describe, expect, test } from "bun:test"
import { Option, Schema } from "effect"

import { labelId, teamId, workflowStateId } from "@/domain/id"
import { IssueSummaryNode } from "@/linear/decode/issue"
import { Viewer } from "@/linear/decode/viewer"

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

const staleRepositories = [
  { key: process.cwd(), team: "OLD", teamId: "00000000-0000-0000-0000-000000000001" },
]

describe("issue reads", () => {
  test("reads a list, a search and a working set from the context", async () => {
    const listLines: string[] = []
    await runIssueMemory(seed, ["list", "--format", "json"], listLines)

    expect(lastJsonRecord(listLines)).toMatchObject({
      issues: [{ identifier: "RAT-1" }, { identifier: "RAT-2" }],
    })

    const searchLines: string[] = []
    await runIssueMemory(seed, ["search", "Body", "--format", "json"], searchLines)

    expect(lastJsonRecord(searchLines)).toMatchObject({
      issues: [{ identifier: "RAT-1" }, { identifier: "RAT-2" }],
    })

    const readLines: string[] = []
    await runIssueMemory(seed, ["RAT-1", "--full", "--format", "json"], readLines)

    expect(lastJsonRecord(readLines)).toMatchObject({
      identifier: "RAT-1",
      description: "Body RAT-1",
    })
  })

  test("uses an explicit team context for the list and search", async () => {
    const listLines: string[] = []
    await runIssueMemory(seed, ["list", "--team", "OPS", "--format", "json"], listLines)

    expect(lastJsonRecord(listLines)).toMatchObject({ issues: [{ identifier: "OPS-1" }] })

    const searchLines: string[] = []
    await runIssueMemory(seed, ["search", "Body", "--team", "OPS", "--format", "json"], searchLines)

    expect(lastJsonRecord(searchLines)).toMatchObject({ issues: [{ identifier: "OPS-1" }] })
  })

  test("list prints the stale-link warning", async () => {
    const errors: string[] = []
    const exit = await runIssueMemory(seed, ["list", "--format", "json"], [], staleRepositories, {
      errors,
    })

    expect(exit.code).toBe(0)
    expect(errors).toEqual(["warning: The stored team key OLD is stale. Repaired the link to RAT."])
  })
})
