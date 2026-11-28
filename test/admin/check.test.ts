import { rootSurface } from "@test/cli-harness"
import { describe, expect, test } from "bun:test"

import { staleCommands } from "@/docs/check"

const staleIn = async (content: string) => staleCommands(content, await rootSurface())

describe("stale command detection", () => {
  test("names the old comment subcommands", async () => {
    expect(await staleIn("Run `rata issue comment create RAT-1`.")).toEqual([
      {
        command: "rata issue comment create",
        replacement: "rata issue comment <ref> --body-file -",
      },
    ])
  })

  test("finds a command inside a pipeline", async () => {
    expect(await staleIn("Run `printf '%s' done | rata team list --format json`.")).toEqual([
      { command: "rata team list", replacement: "rata admin team list" },
    ])
  })

  test("finds a removed create flag", async () => {
    expect(await staleIn("Run `rata issue create --json`.")).toEqual([
      { command: "rata issue create --json", replacement: "rata issue create --format json" },
    ])
  })

  test("finds a removed close flag", async () => {
    expect(await staleIn("Run `rata issue close --comment done`.")).toEqual([
      { command: "rata issue close --comment", replacement: "rata issue close --comment-file" },
    ])
  })

  test("does not name an invalid list flag replacement", async () => {
    expect(await staleIn("Run `rata issue list --children`.")).toEqual([
      {
        command: "rata issue list --children",
        replacement: "Read one issue with rata issue <ref> --full.",
      },
    ])
  })

  test("keeps the fields value in the select replacement", async () => {
    expect(await staleIn("Run `rata issue list --fields id,title`.")).toEqual([
      {
        command: "rata issue list --fields",
        replacement: "rata issue list --select id,title",
      },
    ])
  })

  test("finds a removed create body flag", async () => {
    expect(await staleIn("Run `rata issue create --body Inline`.")).toEqual([
      { command: "rata issue create --body", replacement: "Use --body-file -." },
    ])
  })
})
