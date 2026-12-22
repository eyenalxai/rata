import { runIssueMemory } from "@test/cli-harness"
import {
  child,
  documentOf,
  label,
  makeIssue,
  pullRequest,
  ready,
  seed,
} from "@test/issue-read/fixtures"
import { describe, expect, test } from "bun:test"
import { Array as Arr, Option, Order, Record as Rec, Schema } from "effect"

import { commentId } from "@/domain/id"

const ChildRow = Schema.Struct({
  identifier: Schema.String,
  url: Schema.String,
  labels: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
})

const RelationsRow = Schema.Struct({
  blocks: Schema.Array(Schema.Struct({ identifier: Schema.String })),
  blockedBy: Schema.Array(Schema.Struct({ identifier: Schema.String })),
})

describe("issue <ref>", () => {
  test("returns the working set with sections, blockers, PRs, children and the frontier", async () => {
    const lines: string[] = []
    await runIssueMemory(seed(), ["RAT-1", "--format", "json"], lines)

    const issue = documentOf(lines)
    expect(issue.comments).toBeNull()
    expect(issue.description).toBe("# Destination\nShip the read.\n\n## Notes\nA note.")
    expect(issue.sections).toEqual([
      {
        heading: "Destination",
        level: 1,
        content: "Ship the read.\n\n## Notes\nA note.",
        line: 1,
      },
      { heading: "Notes", level: 2, content: "A note.", line: 4 },
    ])
    expect(issue.blocked).toBe(true)
    expect(issue.blockedBy).toEqual([
      {
        identifier: "RAT-9",
        title: "Blocker",
        state: { name: "Todo", type: "unstarted" },
        closed: false,
      },
    ])
    expect(issue.prs).toEqual([
      expect.objectContaining({
        number: 42,
        repo: "acme/rata",
        url: pullRequest.url,
        checks: null,
      }),
    ])
    expect(issue.children).toEqual([
      expect.objectContaining({ identifier: "RAT-2", blocked: false }),
      expect.objectContaining({ identifier: "RAT-6", blocked: false }),
      expect.objectContaining({ identifier: "RAT-3", blocked: true }),
      expect.objectContaining({ identifier: "RAT-4", blocked: false }),
      expect.objectContaining({ identifier: "RAT-5", blocked: false }),
    ])
    expect(issue.frontier).toEqual([
      expect.objectContaining({ identifier: "RAT-2" }),
      expect.objectContaining({ identifier: "RAT-6" }),
    ])
    expect(issue.nextChild).toMatchObject({ identifier: "RAT-2" })
    expect(issue.url).toBe("https://linear.app/acme/issue/RAT-1/the-map")
    expect(issue.labels).toEqual([label])
    expect(issue.createdAt).toBe("2026-01-01T00:00:00.000Z")
    expect(issue.updatedAt).toBe("2026-01-02T00:00:00.000Z")
  })

  test("reads the working set without a repository link", async () => {
    const lines: string[] = []
    await runIssueMemory(seed(), ["RAT-1", "--format", "json"], lines, [])

    expect(documentOf(lines).identifier).toBe("RAT-1")
  })

  test("adds comments only with --comments", async () => {
    const without: string[] = []
    await runIssueMemory(seed(), ["RAT-1", "--format", "json"], without)
    expect(documentOf(without).comments).toBeNull()

    const withComments: string[] = []
    await runIssueMemory(seed(), ["RAT-1", "--comments", "--format", "json"], withComments)
    expect(documentOf(withComments).comments).toEqual([
      expect.objectContaining({ id: commentId("c1"), body: "First comment" }),
    ])
  })

  test("--summary returns the summary fields only", async () => {
    const lines: string[] = []
    await runIssueMemory(seed(), ["RAT-1", "--summary", "--format", "json"], lines)

    expect(Arr.sort(Rec.keys(documentOf(lines)), Order.String)).toEqual([
      "assignee",
      "createdAt",
      "id",
      "identifier",
      "labels",
      "parent",
      "priority",
      "project",
      "state",
      "title",
      "updatedAt",
      "url",
    ])
  })

  test("--summary validates --select against the summary shape", async () => {
    const selected: string[] = []
    await runIssueMemory(
      seed(),
      ["RAT-1", "--summary", "--select", "identifier,url,labels.name"],
      selected,
    )

    expect(documentOf(selected)).toEqual({
      identifier: "RAT-1",
      labels: ["ready-for-agent"],
      url: "https://linear.app/acme/issue/RAT-1/the-map",
    })

    const rejected: string[] = []
    const exit = await runIssueMemory(
      seed(),
      ["RAT-1", "--summary", "--select", "description"],
      rejected,
    )
    expect(documentOf(rejected)).toMatchObject({ error: { code: "validation" } })
    expect(exit.code).toBe(2)
  })

  test("--full adds relations and full child rows", async () => {
    const lines: string[] = []
    await runIssueMemory(seed(), ["RAT-1", "--full", "--format", "json"], lines)

    const issue = documentOf(lines)
    expect(
      Option.getOrThrow(Schema.decodeUnknownOption(RelationsRow)(issue.relations)),
    ).toMatchObject({
      blocks: [{ identifier: "RAT-6" }],
      blockedBy: [{ identifier: "RAT-9" }],
    })
    const children = Option.getOrThrow(
      Schema.decodeUnknownOption(Schema.Array(ChildRow))(issue.children),
    )
    expect(children).toContainEqual({
      identifier: "RAT-2",
      url: ready.summary.url,
      labels: [label],
    })
  })

  test("orders the frontier by priority and then createdAt", async () => {
    const late = makeIssue({
      identifier: "RAT-7",
      title: "Late ready child",
      priority: "high",
      createdAt: "2026-01-05T00:00:00.000Z",
    })
    const early = makeIssue({
      identifier: "RAT-8",
      title: "Early ready child",
      priority: "high",
      createdAt: "2026-01-01T00:00:00.000Z",
    })
    const parent = {
      ...makeIssue({
        identifier: "RAT-10",
        title: "Tie map",
        state: { name: "In Progress", type: "started" },
      }),
      children: [child(late), child(early)],
    }
    const lines: string[] = []
    await runIssueMemory(seed([parent, late, early]), ["RAT-10", "--format", "json"], lines)

    expect(documentOf(lines).frontier).toEqual([
      expect.objectContaining({ identifier: "RAT-8" }),
      expect.objectContaining({ identifier: "RAT-7" }),
    ])
  })

  test("prints the working set as text", async () => {
    const lines: string[] = []
    await runIssueMemory(seed(), ["RAT-1"], lines)
    const text = Arr.join(lines, "\n")

    expect(text).toContain("RAT-1: The map")
    expect(text).toContain("labels: ready-for-agent")
    expect(text).toContain("url: https://linear.app/acme/issue/RAT-1/the-map")
    expect(text).toContain("open blockers:")
    expect(text).toContain("prs:")
    expect(text).toContain("frontier:")
    expect(text).toContain("next child: RAT-2")
  })

  test("--summary and --full are mutually exclusive", async () => {
    const lines: string[] = []
    const exit = await runIssueMemory(
      seed(),
      ["RAT-1", "--summary", "--full", "--format", "json"],
      lines,
    )

    expect(documentOf(lines)).toMatchObject({ error: { code: "validation" } })
    expect(exit.code).toBe(2)
  })

  test("--summary and --comments are mutually exclusive", async () => {
    const lines: string[] = []
    const exit = await runIssueMemory(
      seed(),
      ["RAT-1", "--summary", "--comments", "--format", "json"],
      lines,
    )

    expect(documentOf(lines)).toMatchObject({ error: { code: "validation" } })
    expect(exit.code).toBe(2)
  })
})
