import { seed } from "@test/apply/fixtures"
import { lastJson, runIssueMemory } from "@test/cli-harness"
import { makeMemoryGateway } from "@test/fake-linear/gateway/memory"
import { describe, expect, test } from "bun:test"
import { Option, Schema, Stream } from "effect"

import { WriteAction } from "@/domain/plan"

const ResultActions = Schema.Struct({
  result: Schema.Struct({ actions: Schema.Array(Schema.Unknown) }),
})

const actionsOf = (lines: readonly string[]): readonly unknown[] =>
  Option.getOrThrow(Schema.decodeUnknownOption(ResultActions)(lastJson(lines))).result.actions

const body = (value: unknown) => Stream.make(new TextEncoder().encode(JSON.stringify(value)))

describe("the write-action vocabulary", () => {
  test("apply and publish report actions that decode with one schema", async () => {
    const seedValue = seed()
    const gateway = makeMemoryGateway(seedValue)
    const applyLines: string[] = []
    await runIssueMemory(
      seedValue,
      ["apply", "RAT-1", "--file", "-", "--format", "json"],
      applyLines,
      undefined,
      { gateway, stdio: { stdin: body({ title: "The map, updated" }) } },
    )
    const publishLines: string[] = []
    await runIssueMemory(
      seedValue,
      ["publish", "--file", "-", "--format", "json"],
      publishLines,
      undefined,
      {
        gateway,
        stdio: {
          stdin: body({
            team: "RAT",
            parent: "RAT-1",
            nodes: [
              { key: "task-a", kind: "ticket", title: "Task A" },
              { key: "task-b", kind: "ticket", title: "Task B", blockedBy: ["task-a"] },
            ],
          }),
        },
      },
    )

    const names = [...actionsOf(applyLines), ...actionsOf(publishLines)].map((action) =>
      Option.getOrThrow(Schema.decodeUnknownOption(WriteAction)(action)),
    )
    expect(names.some((action) => action.action === "update-fields")).toBe(true)
    expect(names.some((action) => action.action === "create")).toBe(true)
    expect(names.some((action) => action.action === "link")).toBe(true)
  })
})
