import { lastJson, runRoot } from "@test/cli-harness"
import { makeFakeLinear } from "@test/fake-linear"
import { describe, expect, test } from "bun:test"
import { Array as Arr, Effect } from "effect"
import { Command, Param } from "effect/cli"

import { createRoot } from "@/cli/registry"
import { CommandMetadata } from "@/cli/surface"

const fake = () => makeFakeLinear({ teams: [], labels: [] })

const futureWrapper = (): Param.Any => {
  const param = Param.String(Param.flagKind, "future")
  Reflect.set(param, "_tag", "Future")
  return param
}

const removed = [
  ["auth", "status"],
  ["whoami"],
  ["config", "show"],
  ["link", "--team", "RAT"],
  ["unlink"],
  ["workspace", "list"],
  ["team", "list"],
  ["project", "list"],
  ["label", "list"],
  ["admin", "doctor"],
] as const

describe("the root surface", () => {
  test("an empty phase 2 root exits 2", async () => {
    const lines: string[] = []
    const exit = await runRoot(fake().handler, ["triage", "--format", "json"], lines)
    expect(lastJson(lines)).toMatchObject({
      error: {
        code: "usage",
        message: "The triage command is not available yet.",
      },
    })
    expect(exit.code).toBe(2)
  })
})

describe("the surface value", () => {
  test("an unknown parameter wrapper fails with a typed SurfaceError", async () => {
    const command = Command.annotate(Command.make("broken"), CommandMetadata, {
      input: { future: futureWrapper() },
    })
    const error = await Effect.runPromise(Effect.flip(createRoot([command])))

    expect(error._tag).toBe("SurfaceError")
    expect(error.code).toBe("internal")
    expect(error.message).toContain("Future")
  })
})

describe("the removed roots", () => {
  for (const args of removed) {
    test(`rata ${Arr.join(args, " ")} exits 2 as an unknown subcommand`, async () => {
      const exit = await runRoot(
        () => {
          throw new Error("a removed root must not call the API")
        },
        args,
        [],
      )
      expect(exit.code).toBe(2)
    })
  }
})
