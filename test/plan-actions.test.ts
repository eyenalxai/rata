import { seed } from "@test/apply/fixtures"
import { runIssueMemory, runRootMemory } from "@test/cli-harness"
import { makeMemoryGateway } from "@test/fake-linear/gateway/memory"
import { describe, expect, test } from "bun:test"
import { Array as Arr, Option, Schema, Stream } from "effect"

import type { WriteAction } from "@/domain/plan"

import { WriteAction as WriteActionSchema } from "@/domain/plan"

const ActionsOutput = Schema.Struct({
  result: Schema.optional(Schema.Struct({ actions: Schema.Array(WriteActionSchema) })),
  actions: Schema.optional(Schema.Array(WriteActionSchema)),
})

const ActionsJson = Schema.fromJsonString(ActionsOutput)

const actionsOf = (lines: readonly string[]): readonly WriteAction[] => {
  const output = Option.getOrThrow(Schema.decodeOption(ActionsJson)(lines.at(-1) ?? ""))
  return output.result?.actions ?? output.actions ?? []
}

const body = (value: unknown) => Stream.make(new TextEncoder().encode(JSON.stringify(value)))

describe("the write-action vocabulary", () => {
  test("apply, publish, config and create report actions that decode with one schema", async () => {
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
    const createLines: string[] = []
    await runIssueMemory(
      seedValue,
      ["create", "--title", "Task A", "--team", "RAT", "--dry-run", "--format", "json"],
      createLines,
      undefined,
      { gateway },
    )
    const configLines: string[] = []
    await runRootMemory(
      seedValue,
      ["admin", "config", "set", "--assignee", "me", "--dry-run", "--format", "json"],
      configLines,
      undefined,
      { gateway },
    )

    const actions = [
      ...actionsOf(applyLines),
      ...actionsOf(publishLines),
      ...actionsOf(createLines),
      ...actionsOf(configLines),
    ]
    expect(Arr.some(actions, (action) => action.action === "update-fields")).toBe(true)
    expect(Arr.some(actions, (action) => action.action === "create")).toBe(true)
    expect(Arr.some(actions, (action) => action.action === "link")).toBe(true)
    expect(Arr.some(actions, (action) => action.action === "config-set")).toBe(true)
    expect(Arr.some(actions, (action) => action.action === "config-unset")).toBe(false)
  })
})
