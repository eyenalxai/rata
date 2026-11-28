import { rootSurface } from "@test/cli-harness"
import { makeFakeLinear } from "@test/fake-linear"
import { docsDirectory, lastJson, profiles, runStatus, team } from "@test/fixtures/status"
import { memoryTree } from "@test/memory-file-system"
import { describe, expect, test } from "bun:test"
import { Option, Schema } from "effect"
import path from "node:path"

import { buildTrackerBlock, trackerMarkers } from "@/docs/blocks"

const triageDocument = [
  "# Triage labels",
  "",
  "| Canonical label | Label in our tracker | Meaning |",
  "| --------------- | -------------------- | ------- |",
  "| `bug` | `bug` | Something is broken |",
  "| `enhancement` | `enhancement` | New feature |",
  "| `needs-triage` | `needs-triage` | Evaluate this issue |",
  "| `needs-info` | `needs-info` | Waiting on the reporter |",
  "| `ready-for-agent` | `ready-for-agent` | Ready for an agent |",
  "| `ready-for-human` | `ready-for-human` | Needs the maintainer |",
  "| `wontfix` | `wontfix` | Will not be addressed |",
].join("\n")

const commandBlock = async (): Promise<string> => buildTrackerBlock(await rootSurface())

const trackerDocument = async (): Promise<string> =>
  [
    "Load the `rata` skill before the first tracker command.",
    "",
    trackerMarkers.begin,
    await commandBlock(),
    trackerMarkers.end,
  ].join("\n")

describe("status documents", () => {
  test("reports an unhealthy triage document without a canonical label header", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    const tracker = path.join(docsDirectory, "issue-tracker.md")
    const triage = path.join(docsDirectory, "triage-labels.md")
    const exit = await runStatus(fake.handler, ["--format", "json"], lines, {
      profiles,
      repositories: [
        { key: process.cwd(), team: "RAT", teamId: "00000000-0000-0000-0000-000000000001" },
      ],
      files: memoryTree(
        new Map([
          [tracker, await trackerDocument()],
          [triage, "# Triage labels\n\nNo table."],
        ]),
      ),
    })

    const document = Option.getOrThrow(
      Schema.decodeUnknownOption(
        Schema.Struct({
          team: Schema.NullOr(Schema.Unknown),
          triage: Schema.Null,
          docs: Schema.Struct({
            triage: Schema.Struct({
              healthy: Schema.NullOr(Schema.Boolean),
              warning: Schema.String,
            }),
          }),
          warning: Schema.String,
        }),
      )(lastJson(lines)),
    )

    expect(exit.code).toBe(0)
    expect(document.team).not.toBeNull()
    expect(document.triage).toBeNull()
    expect(document.docs.triage.healthy).toBe(false)
    expect(document.docs.triage.warning).toContain("canonical label header")
    expect(document.warning).toContain("canonical label header")
  })

  test("reports the triage map and healthy documents", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    const tracker = path.join(docsDirectory, "issue-tracker.md")
    const triage = path.join(docsDirectory, "triage-labels.md")
    await runStatus(fake.handler, ["--format", "json"], lines, {
      profiles,
      repositories: [{ key: process.cwd(), teamId: "00000000-0000-0000-0000-000000000001" }],
      files: memoryTree(
        new Map([
          [tracker, await trackerDocument()],
          [triage, triageDocument],
        ]),
      ),
    })

    expect(lastJson(lines)).toMatchObject({
      docs: {
        tracker: { path: tracker, exists: true, healthy: true, warning: null },
        triage: { path: triage, exists: true, healthy: true, warning: null },
      },
      triage: {
        source: triage,
        roles: {
          bug: "bug",
          enhancement: "enhancement",
          "needs-triage": "needs-triage",
          "needs-info": "needs-info",
          "ready-for-agent": "ready-for-agent",
          "ready-for-human": "ready-for-human",
          wontfix: "wontfix",
        },
      },
      warning: null,
    })
  })

  test("parses a reordered triage table", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    const tracker = path.join(docsDirectory, "issue-tracker.md")
    const triage = path.join(docsDirectory, "triage-labels.md")
    const reordered = [
      "# Triage labels",
      "",
      "| Label in our tracker | Canonical label | Meaning |",
      "| -------------------- | --------------- | ------- |",
      "| `bug` | `bug` | Something is broken |",
      "| `enhancement` | `enhancement` | New feature |",
      "| `needs-triage` | `needs-triage` | Evaluate this issue |",
      "| `needs-info` | `needs-info` | Waiting on the reporter |",
      "| `ready-for-agent` | `ready-for-agent` | Ready for an agent |",
      "| `ready-for-human` | `ready-for-human` | Needs the maintainer |",
      "| `wontfix` | `wontfix` | Will not be addressed |",
    ].join("\n")
    await runStatus(fake.handler, ["--format", "json"], lines, {
      profiles,
      repositories: [{ key: process.cwd(), teamId: "00000000-0000-0000-0000-000000000001" }],
      files: memoryTree(
        new Map([
          [tracker, await trackerDocument()],
          [triage, reordered],
        ]),
      ),
    })

    expect(lastJson(lines)).toMatchObject({
      docs: { triage: { exists: true, healthy: true, warning: null } },
      triage: {
        source: triage,
        roles: {
          bug: "bug",
          enhancement: "enhancement",
          "needs-triage": "needs-triage",
          "needs-info": "needs-info",
          "ready-for-agent": "ready-for-agent",
          "ready-for-human": "ready-for-human",
          wontfix: "wontfix",
        },
      },
      warning: null,
    })
  })

  test("warns when the triage document misses roles", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    const tracker = path.join(docsDirectory, "issue-tracker.md")
    const triage = path.join(docsDirectory, "triage-labels.md")
    await runStatus(fake.handler, ["--format", "json"], lines, {
      profiles,
      repositories: [{ key: process.cwd(), teamId: "00000000-0000-0000-0000-000000000001" }],
      files: memoryTree(
        new Map([
          [tracker, await trackerDocument()],
          [
            triage,
            [
              "| Canonical label | Label in our tracker |",
              "| --- | --- |",
              "| `bug` | `bug` |",
            ].join("\n"),
          ],
        ]),
      ),
    })

    const document = Option.getOrThrow(
      Schema.decodeUnknownOption(
        Schema.Struct({
          docs: Schema.Struct({
            triage: Schema.Struct({
              healthy: Schema.NullOr(Schema.Boolean),
              warning: Schema.String,
            }),
          }),
          warning: Schema.String,
        }),
      )(lastJson(lines)),
    )

    expect(document.docs.triage.healthy).toBe(false)
    expect(document.docs.triage.warning).toContain("needs-triage")
    expect(document.warning).toContain("needs-triage")
  })

  test("warns when the tracker document does not name the rata skill", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    const document = path.join(docsDirectory, "issue-tracker.md")
    const withoutSkill = [trackerMarkers.begin, await commandBlock(), trackerMarkers.end].join("\n")
    const exit = await runStatus(fake.handler, ["--format", "json"], lines, {
      profiles,
      repositories: [
        { key: process.cwd(), team: "RAT", teamId: "00000000-0000-0000-0000-000000000001" },
      ],
      files: memoryTree(new Map([[document, withoutSkill]])),
    })

    expect(exit.code).toBe(0)
    expect(lastJson(lines)).toMatchObject({
      warning: `The tracker document at ${document} does not name the rata skill. Add a line that tells agents to load \`rata\` before the first tracker command.`,
    })
  })

  test("reports a stale tracker command with its replacement", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    const document = path.join(docsDirectory, "issue-tracker.md")
    const stale = [
      "Load the `rata` skill before the first tracker command.",
      "",
      trackerMarkers.begin,
      await commandBlock(),
      trackerMarkers.end,
      "",
      "Run `rata team list` to see the teams.",
    ].join("\n")
    await runStatus(fake.handler, ["--format", "json"], lines, {
      profiles,
      repositories: [
        { key: process.cwd(), team: "RAT", teamId: "00000000-0000-0000-0000-000000000001" },
      ],
      files: memoryTree(new Map([[document, stale]])),
    })

    const result = Option.getOrThrow(
      Schema.decodeUnknownOption(
        Schema.Struct({
          docs: Schema.Struct({
            tracker: Schema.Struct({
              healthy: Schema.NullOr(Schema.Boolean),
              warning: Schema.String,
            }),
          }),
          warning: Schema.String,
        }),
      )(lastJson(lines)),
    )

    expect(result.docs.tracker.healthy).toBe(false)
    expect(result.docs.tracker.warning).toContain("`rata team list` -> `rata admin team list`")
    expect(result.warning).toContain("`rata team list` -> `rata admin team list`")
  })
})
