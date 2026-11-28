import { seed } from "@test/apply/fixtures"
import { lastJson, runIssueMemory } from "@test/cli-harness"
import { makeMemoryGateway } from "@test/fake-linear/gateway/memory"
import { describe, expect, test } from "bun:test"
import { Stream } from "effect"

const unreadStdin = Stream.die("the command read standard input before it validated the input")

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
})
