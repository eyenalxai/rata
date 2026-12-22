import { runTest } from "@test/app"
import { describe, expect, test } from "bun:test"
import { Array as Arr, Effect, String as Str } from "effect"

import { LabelCreateError } from "@/api/label"
import { TeamResolutionError } from "@/api/team"
import { JsonOutput, reportFailure } from "@/cli/output"
import { TrackerError } from "@/domain/error"
import { LinearNetworkError, LinearRateLimitError } from "@/linear/errors"

const runReport = (
  error:
    | LinearNetworkError
    | LinearRateLimitError
    | LabelCreateError
    | TeamResolutionError
    | TrackerError,
  env: Record<string, string>,
  lines: string[],
  json = false,
) => runTest({ env }, reportFailure(error).pipe(Effect.provideService(JsonOutput, json)), { lines })

const networkError = () =>
  new LinearNetworkError({
    message: "Linear returned HTTP 500.",
    cause: new Error("inner failure"),
  })

describe("reportFailure", () => {
  test("prints the cause when RATA_DEBUG is set", async () => {
    const lines: string[] = []
    await runReport(networkError(), { RATA_DEBUG: "1" }, lines)
    expect(lines[0]).toBe("error: Linear returned HTTP 500.")
    expect(Arr.some(lines, (line) => Str.includes("inner failure")(line))).toBe(true)
  })

  test("does not print the cause without RATA_DEBUG", async () => {
    const lines: string[] = []
    await runReport(networkError(), {}, lines)
    expect(lines).toEqual([
      "error: Linear returned HTTP 500.",
      "hint: Check the connection and retry.",
    ])
  })

  test("prints the code and hint in JSON mode", async () => {
    const lines: string[] = []
    await runReport(networkError(), {}, lines, true)
    expect(JSON.parse(lines[0] ?? "")).toEqual({
      error: {
        code: "network",
        message: "Linear returned HTTP 500.",
        hint: "Check the connection and retry.",
      },
    })
  })

  test("keeps a non-JSON cause JSON-safe in JSON debug mode", async () => {
    const lines: string[] = []
    await runReport(
      new TrackerError({ code: "internal", message: "boom", hint: null, cause: 1n }),
      { RATA_DEBUG: "1" },
      lines,
      true,
    )
    expect(JSON.parse(lines[0] ?? "")).toEqual({
      error: {
        code: "internal",
        message: "boom",
        hint: null,
        details: { cause: "1n" },
      },
    })
  })

  test("maps a rate limit to the retry hint", async () => {
    const lines: string[] = []
    await runReport(
      new LinearRateLimitError({ message: "Too many requests.", retryAfterSeconds: 3 }),
      {},
      lines,
      true,
    )
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      error: { code: "rate_limited", hint: "Retry later.", retryAfterSeconds: 3 },
    })
  })

  test("maps a duplicate label to conflict", async () => {
    const lines: string[] = []
    await runReport(
      new LabelCreateError({ labelName: "bug", message: "The label already exists." }),
      {},
      lines,
      true,
    )
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      error: { code: "conflict" },
    })
  })

  test("maps a missing team link to not_linked", async () => {
    const lines: string[] = []
    await runReport(
      new TeamResolutionError({ message: "No team. Pass --team, or run `rata admin link`." }),
      {},
      lines,
      true,
    )
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      error: { code: "not_linked" },
    })
  })
})
