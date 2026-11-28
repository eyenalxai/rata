import type { Handler } from "@test/fake-linear/model"

import { cliLayer, lastJson, runRoot } from "@test/cli-harness"
import { commandRoot } from "@test/cli-root"
import { makeFakeLinear } from "@test/fake-linear"
import { defaultViewer } from "@test/fake-linear/model"
import { describe, expect, test } from "bun:test"
import { Effect } from "effect"

import { teamCommand } from "@/cli/registry"
import { runCli } from "@/cli/runner"

const team = {
  id: "00000000-0000-0000-0000-000000000001",
  key: "RAT",
  name: "Rata",
  timezone: "America/Los_Angeles",
}

const runTeam = (handler: Handler, args: readonly string[], lines: string[]) =>
  commandRoot(teamCommand).pipe(
    Effect.flatMap((root) => runCli("test", root)),
    Effect.provide(cliLayer(handler, args, lines, [{ key: process.cwd(), team: "RAT" }])),
    Effect.runPromise,
  )

describe("global output flags", () => {
  test("defaults a migrated command to JSON off a terminal", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    await commandRoot(teamCommand).pipe(
      Effect.flatMap((root) => runCli("test", root)),
      Effect.provide(
        cliLayer(fake.handler, ["list"], lines, [{ key: process.cwd(), team: "RAT" }], {
          stdio: { stdoutIsTerminal: Effect.succeed(false) },
        }),
      ),
      Effect.runPromise,
    )

    expect(lastJson(lines)).toEqual({
      teams: [team],
      pageInfo: { hasNextPage: false, endCursor: "00000000-0000-0000-0000-000000000001" },
    })
  })

  test("migrates admin auth status to the JSON default off a terminal", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    await runRoot(fake.handler, ["admin", "auth", "status"], lines, [], {
      stdio: { stdoutIsTerminal: Effect.succeed(false) },
    })

    expect(lastJson(lines)).toMatchObject({
      authenticated: true,
      viewer: {
        name: defaultViewer.name,
        email: defaultViewer.email,
      },
    })
  })

  test("accepts --format before the subcommand", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    await runTeam(fake.handler, ["--format", "json", "list"], lines)
    expect(lastJson(lines)).toEqual({
      teams: [team],
      pageInfo: { hasNextPage: false, endCursor: "00000000-0000-0000-0000-000000000001" },
    })
  })

  test("accepts --format after the subcommand", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    await runTeam(fake.handler, ["list", "--format", "json"], lines)
    expect(lastJson(lines)).toEqual({
      teams: [team],
      pageInfo: { hasNextPage: false, endCursor: "00000000-0000-0000-0000-000000000001" },
    })
  })

  test("selects fields on a read command", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    await runTeam(fake.handler, ["list", "--format", "json", "--select", "key,name"], lines)
    expect(lastJson(lines)).toEqual({
      teams: [{ key: "RAT", name: "Rata" }],
      pageInfo: { hasNextPage: false, endCursor: "00000000-0000-0000-0000-000000000001" },
    })
  })

  test("selects fields on admin auth status", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    await runRoot(
      fake.handler,
      ["admin", "auth", "status", "--format", "json", "--select", "viewer.name"],
      lines,
    )
    expect(lastJson(lines)).toEqual({ viewer: { name: defaultViewer.name } })
  })

  test("team delete without a TTY exits 2 with a --yes hint", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    const exit = await runTeam(fake.handler, ["delete", "RAT", "--format", "json"], lines)

    expect(exit.code).toBe(2)
    expect(JSON.parse(lines.at(-1) ?? "")).toMatchObject({
      error: { code: "validation", hint: "Pass --yes to skip the prompt." },
    })
  })

  test("rejects an unknown field path", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    await runTeam(fake.handler, ["list", "--format", "json", "--select", "nope"], lines)
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      error: { code: "validation" },
    })
  })

  test("lists the valid paths in the hint of an unknown field path", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    await runTeam(fake.handler, ["list", "--format", "json", "--select", "nope"], lines)
    expect(JSON.parse(lines[0] ?? "")).toMatchObject({
      error: { hint: "Valid paths: id, key, name, timezone." },
    })
  })
})
