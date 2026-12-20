import { lastJson, lastJsonRecord, runIssueMemory } from "@test/cli-harness"
import { documentOf, makeIssue, seed } from "@test/issue-read/fixtures"
import { describe, expect, test } from "bun:test"
import { Array as Arr, Option, Schema } from "effect"

import { issueId } from "@/domain/id"

const ItemsDocument = Schema.Struct({
  items: Schema.Array(Schema.Struct({ identifier: Schema.String })),
})
const SelectedDocument = Schema.Struct({
  children: Schema.Array(Schema.String),
  frontier: Schema.Array(Schema.String),
})

describe("issue <ref>...", () => {
  test("reads many refs in one call", async () => {
    const lines: string[] = []
    await runIssueMemory(seed(), ["RAT-1", "RAT-2", "RAT-3", "--format", "json"], lines)

    const page = Option.getOrThrow(Schema.decodeUnknownOption(ItemsDocument)(lastJson(lines)))
    expect(lastJsonRecord(lines).pageInfo).toEqual({ hasNextPage: false, endCursor: null })
    expect(Arr.map(page.items, (item) => item.identifier)).toEqual(["RAT-1", "RAT-2", "RAT-3"])
  })

  test("selects fields through arrays", async () => {
    const lines: string[] = []
    await runIssueMemory(
      seed(),
      ["RAT-1", "--select", "children.identifier,frontier.identifier", "--format", "json"],
      lines,
    )

    expect(
      Option.getOrThrow(Schema.decodeUnknownOption(SelectedDocument)(lastJson(lines))),
    ).toEqual({
      children: ["RAT-2", "RAT-6", "RAT-3", "RAT-4", "RAT-5"],
      frontier: ["RAT-2", "RAT-6"],
    })
  })

  test("reports a missing ref in a mixed batch as not_found", async () => {
    const lines: string[] = []
    const exit = await runIssueMemory(
      seed(),
      ["RAT-1", "RAT-404", "RAT-2", "--format", "json"],
      lines,
    )

    expect(lastJsonRecord(lines)).toMatchObject({ error: { code: "not_found" } })
    expect(exit.code).toBe(3)
  })

  test("reports a missing ref as not_found", async () => {
    const lines: string[] = []
    const exit = await runIssueMemory(seed(), ["RAT-404", "--format", "json"], lines)

    expect(lastJsonRecord(lines)).toMatchObject({ error: { code: "not_found" } })
    expect(exit.code).toBe(3)
  })

  test("rejects a malformed ref with validation", async () => {
    const lines: string[] = []
    const exit = await runIssueMemory(seed(), ["not a ref", "--format", "json"], lines)

    expect(lastJsonRecord(lines)).toMatchObject({ error: { code: "validation" } })
    expect(exit.code).toBe(2)
  })

  test("accepts a linear.app URL ref", async () => {
    const lines: string[] = []
    await runIssueMemory(
      seed(),
      ["https://linear.app/acme/issue/RAT-2/ready-child", "--format", "json"],
      lines,
    )

    expect(documentOf(lines).identifier).toBe("RAT-2")
  })

  test("looks up an issue by an uppercase UUID", async () => {
    const uuid = "5f0c1f2a-3b4c-4d5e-8f90-1234567890ab"
    const issue = makeIssue({ identifier: "RAT-30", title: "UUID issue" })
    const seeded = { ...issue, summary: { ...issue.summary, id: issueId(uuid) } }
    const lines: string[] = []
    await runIssueMemory(
      seed([seeded]),
      ["5F0C1F2A-3B4C-4D5E-8F90-1234567890AB", "--format", "json"],
      lines,
    )

    expect(documentOf(lines).identifier).toBe("RAT-30")
  })

  test("selects summary fields in the working read", async () => {
    const lines: string[] = []
    await runIssueMemory(seed(), ["RAT-1", "--select", "url,labels.name"], lines)

    expect(documentOf(lines)).toEqual({
      labels: ["ready-for-agent"],
      url: "https://linear.app/acme/issue/RAT-1/the-map",
    })
  })

  test("selects relation fields in the full read", async () => {
    const lines: string[] = []
    await runIssueMemory(
      seed(),
      ["RAT-1", "--full", "--select", "relations.blocks.identifier"],
      lines,
    )

    expect(documentOf(lines)).toEqual({
      relations: { blocks: ["RAT-6"] },
    })
  })

  test("rejects a full-only path in the working mode", async () => {
    const lines: string[] = []
    const exit = await runIssueMemory(seed(), ["RAT-1", "--select", "relations.blocks"], lines)

    expect(lastJsonRecord(lines)).toMatchObject({ error: { code: "validation" } })
    expect(exit.code).toBe(2)
  })

  test("rejects an unknown selected path", async () => {
    const lines: string[] = []
    const exit = await runIssueMemory(seed(), ["RAT-1", "--select", "children.naem"], lines)

    expect(lastJsonRecord(lines)).toMatchObject({ error: { code: "validation" } })
    expect(exit.code).toBe(2)
  })
})
