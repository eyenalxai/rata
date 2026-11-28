import { runTest } from "@test/app"
import { seed } from "@test/apply/fixtures"
import { lastJson, runIssueMemory } from "@test/cli-harness"
import { makeMemoryGateway } from "@test/fake-linear/gateway/memory"
import { describe, expect, test } from "bun:test"
import { Effect, Option, Stream } from "effect"

import type { CommandControl } from "@/cli/spec"

import { applySpec } from "@/cli/issue/apply"
import { handoffSpec } from "@/cli/issue/handoff"

const unreadStdin = Stream.die("the command read standard input before it validated the input")

const control = (bodyFile: Option.Option<string>): CommandControl => ({
  format: "json",
  select: Option.none(),
  dryRun: false,
  ifUnchanged: Option.none(),
  bodyFile,
  readBody: Effect.die("the command read the body before it checked the body file"),
})

describe("the lazy body read", () => {
  test("comment rejects a missing dedupe key before it reads standard input", async () => {
    const seedValue = seed()
    const lines: string[] = []
    const exit = await runIssueMemory(
      seedValue,
      ["comment", "RAT-1", "--body-file", "-", "--format", "json"],
      lines,
      undefined,
      {
        gateway: makeMemoryGateway(seedValue),
        stdio: { stdin: unreadStdin },
      },
    )

    expect(exit.code).toBe(2)
    expect(lastJson(lines)).toEqual({
      error: {
        code: "validation",
        message: "The --dedupe-key flag is required.",
        hint: "Pass a stable key so a retry returns skipped instead of posting again.",
      },
    })
  })

  test("apply reports the empty document before the ref or the repository", async () => {
    const error = await runTest(
      { repositories: [] },
      applySpec
        .run(
          { ref: "not a reference", file: "-", ifUnchanged: Option.none(), dryRun: false },
          control(Option.none()),
        )
        .pipe(Effect.flip),
    )

    expect(error).toMatchObject({ code: "validation", message: "The apply document is empty." })
  })

  test("handoff reports the empty document before the ref or the repository", async () => {
    const error = await runTest(
      { repositories: [] },
      handoffSpec
        .run({ ref: "not a reference", file: "-", dryRun: false }, control(Option.none()))
        .pipe(Effect.flip),
    )

    expect(error).toMatchObject({ code: "validation", message: "The handoff document is empty." })
  })
})
