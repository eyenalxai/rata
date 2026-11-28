import { runTest } from "@test/app"
import { describe, expect, test } from "bun:test"
import { Option } from "effect"

import { readBodyInput } from "@/cli/input"

const files = new Map([["notes.md", "from the file"]])

const read = (bodyFile: Option.Option<string>) =>
  runTest({ files: { directories: [], files } }, readBodyInput(bodyFile))

describe("readBodyInput", () => {
  test("reads the body file", async () => {
    expect(await read(Option.some("notes.md"))).toEqual(Option.some("from the file"))
  })

  test("returns none when the flag is not set", async () => {
    expect(await read(Option.none())).toEqual(Option.none())
  })
})
