/* oxlint-disable unicorn/no-await-expression-member, max-lines -- behaviour tests read many fields from one result; grouping them by command keeps the file reviewable. */
import type { MemoryIssue, MemorySeed } from "@test/fake-linear/gateway/model"

import {
  issueWithDuplicateHeading,
  issueWithNestedSections,
  makeIssue,
  project,
  seed,
  seedWithMember,
  viewer,
} from "@test/apply/fixtures"
import { lastJson, runIssueMemory, runRootMemory } from "@test/cli-harness"
import { makeMemoryGateway } from "@test/fake-linear/gateway/memory"
import { withIssueId } from "@test/fake-linear/gateway/model"
import { describe, expect, test } from "bun:test"
import { Option, Schema, Stream } from "effect"

import type { LinearGatewayShape } from "@/linear/gateway"

import { projectId } from "@/domain/id"

const recordOf = (value: unknown): Record<string, unknown> =>
  Option.getOrThrow(Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown))(value))

const resultOf = (lines: readonly string[]): Record<string, unknown> =>
  recordOf(recordOf(lastJson(lines)).result)

const runApply = async (
  seedValue: MemorySeed,
  gateway: LinearGatewayShape,
  document: unknown,
  ref = "RAT-1",
  extraArgs: readonly string[] = [],
) => {
  const lines: string[] = []
  const exit = await runIssueMemory(
    seedValue,
    ["apply", ref, "--file", "-", "--format", "json", ...extraArgs],
    lines,
    undefined,
    {
      gateway,
      stdio: { stdin: Stream.make(new TextEncoder().encode(JSON.stringify(document))) },
    },
  )
  return { exit, lines }
}

const readIssue = async (seedValue: MemorySeed, gateway: LinearGatewayShape, ref = "RAT-1") => {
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

describe("issue apply", () => {
  test("updates fields, labels, sections, a comment and relations in one document", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines } = await runApply(seedValue, gateway, {
      title: "The map, updated",
      state: "Done",
      assignee: "me",
      priority: "urgent",
      labels: { add: ["bug"], remove: ["ready-for-agent"] },
      sections: [
        { heading: "Notes", mode: "replace", content: "Replaced." },
        { heading: "Handoff log", mode: "append", content: "PR #42 is open." },
      ],
      comment: { body: "All done.", dedupeKey: "apply-1" },
      relations: { related: ["RAT-3"] },
    })

    const result = resultOf(lines)
    expect(result).toMatchObject({
      action: "apply",
      status: "updated",
      dryRun: false,
      snapshot: "2026-01-03T00:00:00.000Z",
    })
    expect(result.changed).toEqual([
      "title",
      "state",
      "assignee",
      "priority",
      "label:+bug",
      "label:-ready-for-agent",
      "section:Notes",
      "section:Handoff log",
      "comment",
      "relation:related:RAT-3",
    ])
    expect(result.actions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: "update-fields", status: "updated" }),
        expect.objectContaining({ action: "add-label", status: "updated" }),
        expect.objectContaining({ action: "remove-label", status: "updated" }),
        expect.objectContaining({ action: "section-replace", status: "updated" }),
        expect.objectContaining({ action: "section-append", status: "updated" }),
        expect.objectContaining({ action: "comment-create", status: "updated" }),
        expect.objectContaining({ action: "relation-add", status: "updated" }),
      ]),
    )

    const issue = await readIssue(seedValue, gateway)
    expect(issue).toMatchObject({
      title: "The map, updated",
      state: { name: "Done", type: "completed" },
      priority: "urgent",
      assignee: { id: "user-1" },
    })
    expect(issue.description).toBe(
      "# Destination\nShip the write.\n\n## Notes\n\nReplaced.\n\n## Handoff log\n\nPR #42 is open.",
    )
    expect(issue.labels).toEqual([expect.objectContaining({ name: "bug" })])
    expect(issue.comments).toEqual([expect.objectContaining({ body: "All done." })])
    expect(issue.relations).toMatchObject({
      blocks: [expect.objectContaining({ identifier: "RAT-2" })],
      blockedBy: [expect.objectContaining({ identifier: "RAT-9" })],
      related: [expect.objectContaining({ identifier: "RAT-3" })],
    })
  })

  test("a dry run returns the plan and writes nothing", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines } = await runApply(
      seedValue,
      gateway,
      {
        title: "Changed title",
        labels: { add: ["bug"] },
        comment: { body: "Changed.", dedupeKey: "dry-1" },
      },
      "RAT-1",
      ["--dry-run"],
    )

    const result = resultOf(lines)
    expect(result).toMatchObject({ status: "updated", dryRun: true })
    expect(result.changed).toEqual(["title", "label:+bug", "comment"])

    const issue = await readIssue(seedValue, gateway)
    expect(issue.title).toBe("The map")
    expect(issue.labels).toEqual([expect.objectContaining({ name: "ready-for-agent" })])
    expect(issue.comments).toEqual([])
  })

  test("a no-op returns skipped", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines } = await runApply(seedValue, gateway, {
      title: "The map",
      labels: { add: ["ready-for-agent"] },
      relations: { blockedBy: ["RAT-9"], blocks: ["RAT-2"] },
    })

    expect(resultOf(lines)).toMatchObject({ status: "skipped", changed: [] })
  })

  test("a stale --if-unchanged exits 4", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runApply(
      seedValue,
      gateway,
      { title: "Changed title" },
      "RAT-1",
      ["--if-unchanged", "2025-01-01T00:00:00.000Z"],
    )

    expect(exit.code).toBe(4)
    expect(lastJson(lines)).toMatchObject({ error: { code: "conflict" } })
    expect((await readIssue(seedValue, gateway)).title).toBe("The map")
  })

  test("a dry run with a stale --if-unchanged exits 4", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runApply(
      seedValue,
      gateway,
      { title: "Changed title" },
      "RAT-1",
      ["--dry-run", "--if-unchanged", "2025-01-01T00:00:00.000Z"],
    )

    expect(exit.code).toBe(4)
    expect(lastJson(lines)).toMatchObject({ error: { code: "conflict" } })
    expect((await readIssue(seedValue, gateway)).title).toBe("The map")
  })

  test("apply rejects the old --fields flag", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const lines: string[] = []
    const exit = await runRootMemory(
      seedValue,
      ["issue", "apply", "RAT-1", "--file", "-", "--format", "json", "--fields", "title"],
      lines,
      undefined,
      {
        gateway,
        stdio: {
          stdin: Stream.make(new TextEncoder().encode(JSON.stringify({ title: "Changed" }))),
        },
      },
    )

    expect(exit.code).toBe(2)
    expect(lastJson(lines)).toMatchObject({
      error: { code: "usage", hint: "Use --format json; --select replaces --fields." },
    })
  })

  test("rejects an unknown assignee UUID before any write", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runApply(seedValue, gateway, {
      title: "Changed title",
      assignee: "00000000-0000-4000-8000-000000000000",
    })

    expect(exit.code).toBe(3)
    expect(lastJson(lines)).toMatchObject({ error: { code: "not_found" } })
    expect((await readIssue(seedValue, gateway)).title).toBe("The map")
  })

  test("assigns a user UUID after checking the member exists", async () => {
    const memberId = "5f0c1f2a-3b4c-4d5e-8f90-1234567890ab"
    const seedValue = seedWithMember(memberId)
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runApply(seedValue, gateway, { assignee: memberId })

    expect(exit.code).toBe(0)
    expect(resultOf(lines)).toMatchObject({ status: "updated", changed: ["assignee"] })
    expect((await readIssue(seedValue, gateway)).assignee).toMatchObject({ id: memberId })
  })

  test("clears the assignee with none", async () => {
    const assigned = makeIssue({ identifier: "RAT-40", assignee: viewer })
    const seedValue = seed({ issues: [assigned] })
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runApply(seedValue, gateway, { assignee: "none" }, "RAT-40")

    expect(exit.code).toBe(0)
    expect(resultOf(lines)).toMatchObject({ status: "updated", changed: ["assignee"] })
    expect((await readIssue(seedValue, gateway, "RAT-40")).assignee).toBeNull()
  })

  test("rejects a trashed project by name before any write", async () => {
    const seedValue = { ...seed(), projects: [{ ...project, trashed: true }] }
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runApply(seedValue, gateway, { project: "Tracker" })

    expect(exit.code).toBe(4)
    expect(lastJson(lines)).toMatchObject({
      error: {
        code: "conflict",
        message:
          "The project Tracker (p1) is in the trash. Run `rata admin project restore` to bring it back.",
      },
    })
    expect((await readIssue(seedValue, gateway)).project).toBeNull()
  })

  test("rejects an unknown project UUID before any write", async () => {
    const uuid = "0f8fad5b-d9cb-469f-a165-70867728950e"
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runApply(seedValue, gateway, { project: uuid })

    expect(exit.code).toBe(3)
    expect(lastJson(lines)).toMatchObject({
      error: {
        code: "not_found",
        message: `No project with id ${uuid}. Run \`rata admin project list\` to see the projects.`,
      },
    })
    expect((await readIssue(seedValue, gateway)).project).toBeNull()
  })

  test("sets the project from a UUID after resolving it", async () => {
    const uuid = "0f8fad5b-d9cb-469f-a165-70867728950e"
    const seedValue = { ...seed(), projects: [{ ...project, id: projectId(uuid) }] }
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runApply(seedValue, gateway, { project: uuid })

    expect(exit.code).toBe(0)
    expect(resultOf(lines)).toMatchObject({ status: "updated", changed: ["project"] })
    expect((await readIssue(seedValue, gateway)).project).toMatchObject({ id: uuid })
  })

  test("a partial failure returns the applied actions and the failed action", async () => {
    const seedValue = seed({ failOn: ["mutation CreateComment"] })
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runApply(seedValue, gateway, {
      title: "Changed title",
      comment: { body: "Cannot post.", dedupeKey: "fail-1" },
    })

    const result = resultOf(lines)
    expect(result).toMatchObject({
      status: "failed",
      changed: ["title"],
      failed: {
        action: "comment-create",
        status: "failed",
      },
      error: { code: "internal" },
    })
    expect(result.actions).toEqual([
      expect.objectContaining({ action: "update-fields", status: "updated" }),
    ])
    expect(exit.code).toBe(1)
    expect((await readIssue(seedValue, gateway)).title).toBe("Changed title")
  })

  test("rejects an uppercase UUID as its own parent", async () => {
    const uuid = "5f0c1f2a-3b4c-4d5e-8f90-1234567890ab"
    const issue = withIssueId(makeIssue({ identifier: "RAT-30", title: "UUID issue" }), uuid)
    const seedValue = seed({ issues: [issue] })
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runApply(
      seedValue,
      gateway,
      { parent: "5F0C1F2A-3B4C-4D5E-8F90-1234567890AB" },
      "RAT-30",
    )

    expect(exit.code).toBe(2)
    expect(lastJson(lines)).toMatchObject({ error: { code: "validation" } })
    expect((await readIssue(seedValue, gateway, "RAT-30")).parent).toBeNull()
  })
})

describe("issue apply sections", () => {
  test("replace rewrites the content under one heading", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines } = await runApply(seedValue, gateway, {
      sections: [{ heading: "Notes", mode: "replace", content: "Replaced." }],
    })

    expect(resultOf(lines).status).toBe("updated")
    expect((await readIssue(seedValue, gateway)).description).toBe(
      "# Destination\nShip the write.\n\n## Notes\n\nReplaced.",
    )
  })

  test("append adds content to an existing section", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    await runApply(seedValue, gateway, {
      sections: [{ heading: "Notes", mode: "append", content: "Appended." }],
    })

    expect((await readIssue(seedValue, gateway)).description).toBe(
      "# Destination\nShip the write.\n\n## Notes\nA note.\n\nAppended.",
    )
  })

  test("append creates a missing heading at the end", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    await runApply(seedValue, gateway, {
      sections: [{ heading: "Handoff log", mode: "append", content: "PR #42 is open." }],
    })

    expect((await readIssue(seedValue, gateway)).description).toBe(
      "# Destination\nShip the write.\n\n## Notes\nA note.\n\n## Handoff log\n\nPR #42 is open.",
    )
  })

  test("two non-overlapping section edits both apply", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines } = await runApply(seedValue, gateway, {
      sections: [
        { heading: "Notes", mode: "replace", content: "Replaced." },
        { heading: "Handoff log", mode: "append", content: "Started." },
      ],
    })

    const result = resultOf(lines)
    expect(result).toMatchObject({ status: "updated" })
    expect(result.changed).toEqual(["section:Notes", "section:Handoff log"])
    expect(result.actions).toEqual([
      expect.objectContaining({ action: "section-replace", status: "updated" }),
      expect.objectContaining({ action: "section-append", status: "updated" }),
    ])
    expect((await readIssue(seedValue, gateway)).description).toBe(
      "# Destination\nShip the write.\n\n## Notes\n\nReplaced.\n\n## Handoff log\n\nStarted.",
    )
  })

  test("a nested child replace and its parent replace fail as ambiguous", async () => {
    const seedValue = seed({ issues: [issueWithNestedSections] })
    const gateway = makeMemoryGateway(seedValue)
    const { exit, lines } = await runApply(
      seedValue,
      gateway,
      {
        sections: [
          { heading: "Child", mode: "replace", content: "New child." },
          { heading: "Parent", mode: "replace", content: "New parent." },
        ],
      },
      "RAT-21",
    )

    expect(exit.code).toBe(2)
    expect(lastJson(lines)).toMatchObject({ error: { code: "ambiguous" } })
    expect((await readIssue(seedValue, gateway, "RAT-21")).description).toBe(
      issueWithNestedSections.description,
    )
  })

  test("a replace of a missing heading fails before the first write", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines } = await runApply(seedValue, gateway, {
      title: "Changed title",
      sections: [{ heading: "Missing", mode: "replace", content: "Nothing." }],
    })

    expect(lastJson(lines)).toMatchObject({ error: { code: "not_found" } })
    expect((await readIssue(seedValue, gateway)).title).toBe("The map")
  })

  test("a duplicate heading is ambiguous", async () => {
    const seedValue = seed({ issues: [issueWithDuplicateHeading] })
    const gateway = makeMemoryGateway(seedValue)
    const { lines, exit } = await runApply(
      seedValue,
      gateway,
      { sections: [{ heading: "Notes", mode: "replace", content: "Replaced." }] },
      "RAT-20",
    )

    expect(exit.code).toBe(2)
    expect(lastJson(lines)).toMatchObject({ error: { code: "ambiguous" } })
    expect((await readIssue(seedValue, gateway, "RAT-20")).description).toBe(
      issueWithDuplicateHeading.description,
    )
  })
})

describe("issue apply relations and comments", () => {
  test("relations are a set: an existing edge is skipped", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const { lines } = await runApply(seedValue, gateway, {
      relations: {
        blocks: ["RAT-2"],
        blockedBy: ["RAT-9"],
        related: ["RAT-3"],
        duplicate: ["RAT-4"],
      },
    })

    const result = resultOf(lines)
    expect(result.status).toBe("updated")
    expect(result.changed).toEqual(["relation:related:RAT-3", "relation:duplicate:RAT-4"])
    expect(result.actions).toEqual([
      expect.objectContaining({ action: "relation-add", status: "skipped" }),
      expect.objectContaining({ action: "relation-add", status: "skipped" }),
      expect.objectContaining({ action: "relation-add", status: "updated" }),
      expect.objectContaining({ action: "relation-add", status: "updated" }),
    ])
    expect((await readIssue(seedValue, gateway)).relations).toMatchObject({
      blocks: [expect.objectContaining({ identifier: "RAT-2" })],
      blockedBy: [expect.objectContaining({ identifier: "RAT-9" })],
      related: [expect.objectContaining({ identifier: "RAT-3" })],
      duplicates: [expect.objectContaining({ identifier: "RAT-4" })],
    })
  })

  test("an existing edge given as an uppercase UUID is skipped", async () => {
    const sourceUuid = "5f0c1f2a-3b4c-4d5e-8f90-1234567890ab"
    const targetUuid = "6a1d2e3b-4c5d-4e6f-9a01-234567890abc"
    const source = withIssueId(makeIssue({ identifier: "RAT-30" }), sourceUuid)
    const target = withIssueId(makeIssue({ identifier: "RAT-31" }), targetUuid)
    const linked: MemoryIssue = {
      ...source,
      relations: [
        {
          type: "related",
          relatedIssue: {
            id: target.summary.id,
            identifier: target.summary.identifier,
            title: target.summary.title,
            state: target.summary.state,
          },
        },
      ],
    }
    const seedValue = seed({ issues: [linked, target] })
    const gateway = makeMemoryGateway(seedValue)
    const { lines } = await runApply(
      seedValue,
      gateway,
      { relations: { related: ["6A1D2E3B-4C5D-4E6F-9A01-234567890ABC"] } },
      "RAT-30",
    )

    expect(resultOf(lines)).toMatchObject({ status: "skipped", changed: [] })
    expect((await readIssue(seedValue, gateway, "RAT-30")).relations).toMatchObject({
      related: [expect.objectContaining({ identifier: "RAT-31" })],
    })
  })

  test("a comment dedupe key makes a retry skipped", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const document = { comment: { body: "Started.", dedupeKey: "start-1" } }

    const { lines: first } = await runApply(seedValue, gateway, document)
    expect(resultOf(first)).toMatchObject({ status: "updated" })

    const { lines: second } = await runApply(seedValue, gateway, document)
    expect(resultOf(second)).toMatchObject({ status: "skipped", changed: [] })

    expect((await readIssue(seedValue, gateway)).comments).toEqual([
      expect.objectContaining({ body: "Started." }),
    ])
  })

  test("issue relate adds and removes one edge", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const added: string[] = []
    await runIssueMemory(
      seedValue,
      ["relate", "RAT-1", "--related", "RAT-3", "--format", "json"],
      added,
      undefined,
      { gateway },
    )
    expect(resultOf(added)).toMatchObject({ action: "relate", status: "updated" })
    expect((await readIssue(seedValue, gateway)).relations).toMatchObject({
      related: [expect.objectContaining({ identifier: "RAT-3" })],
    })

    const removed: string[] = []
    await runIssueMemory(
      seedValue,
      ["relate", "RAT-1", "--related", "RAT-3", "--remove", "--format", "json"],
      removed,
      undefined,
      { gateway },
    )
    expect(resultOf(removed)).toMatchObject({ action: "relate", status: "updated" })
    expect((await readIssue(seedValue, gateway)).relations).toMatchObject({ related: [] })
  })

  test("issue comment posts one comment", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const lines: string[] = []
    await runIssueMemory(
      seedValue,
      ["comment", "RAT-1", "--body-file", "-", "--dedupe-key", "note-1", "--format", "json"],
      lines,
      undefined,
      {
        gateway,
        stdio: { stdin: Stream.make(new TextEncoder().encode("A note.")) },
      },
    )

    expect(resultOf(lines)).toMatchObject({ action: "comment", status: "updated" })
    expect((await readIssue(seedValue, gateway)).comments).toEqual([
      expect.objectContaining({ body: "A note." }),
    ])
  })

  test("issue comment requires a dedupe key", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const lines: string[] = []
    const exit = await runIssueMemory(
      seedValue,
      ["comment", "RAT-1", "--body-file", "-", "--format", "json"],
      lines,
      undefined,
      {
        gateway,
        stdio: { stdin: Stream.make(new TextEncoder().encode("A note.")) },
      },
    )

    expect(exit.code).toBe(2)
    expect(lastJson(lines)).toMatchObject({ error: { code: "validation" } })
    expect((await readIssue(seedValue, gateway)).comments).toEqual([])
  })

  test("issue comment retry with the same key is skipped", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const run = async () => {
      const lines: string[] = []
      await runIssueMemory(
        seedValue,
        ["comment", "RAT-1", "--body-file", "-", "--dedupe-key", "note-2", "--format", "json"],
        lines,
        undefined,
        {
          gateway,
          stdio: { stdin: Stream.make(new TextEncoder().encode("A note.")) },
        },
      )
      return lines
    }

    expect(resultOf(await run())).toMatchObject({ status: "updated" })
    expect(resultOf(await run())).toMatchObject({ status: "skipped" })
    expect((await readIssue(seedValue, gateway)).comments).toHaveLength(1)
  })
})

describe("removed write forms", () => {
  const removedForms = [
    ["update", "RAT-1", "--state", "Done"],
    ["label", "add", "RAT-1", "bug"],
    ["section", "replace", "RAT-1", "Notes", "--body-file", "-"],
    ["assign", "RAT-1", "--assignee", "me"],
    ["unassign", "RAT-1"],
    ["reopen", "RAT-1"],
    ["link", "RAT-1", "--blocks", "RAT-2"],
    ["unlink", "RAT-1", "--blocks", "RAT-2"],
    ["comment", "create", "RAT-1", "--body-file", "-"],
  ] as const

  for (const args of removedForms) {
    test(`${args[0]} exits 2`, async () => {
      const lines: string[] = []
      const exit = await runRootMemory(seed(), ["issue", ...args, "--format", "json"], lines)
      expect(exit.code).toBe(2)
      expect(lastJson(lines)).toMatchObject({ error: { code: "usage" } })
    })
  }
})
