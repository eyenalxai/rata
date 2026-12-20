import { describe, expect, test } from "bun:test"
import { Array as Arr, Option, String as Str } from "effect"

import { unifiedDiff } from "@/domain/body/diff"

describe("unifiedDiff", () => {
  test("reports a replacement with context", () => {
    expect(unifiedDiff("a\nb\nc\n", "a\nB\nc\n")).toBe(
      Arr.join(["@@ -1,3 +1,3 @@", " a", "-b", "+B", " c"], "\n"),
    )
  })

  test("reports an addition at the end", () => {
    expect(unifiedDiff("a\n", "a\nb\n")).toBe(Arr.join(["@@ -1 +1,2 @@", " a", "+b"], "\n"))
  })

  test("reports a removal", () => {
    expect(unifiedDiff("a\nb\n", "a\n")).toBe(Arr.join(["@@ -1,2 +1 @@", " a", "-b"], "\n"))
  })

  test("reports an addition at the start", () => {
    expect(unifiedDiff("a\n", "b\na\n")).toBe(Arr.join(["@@ -1 +1,2 @@", "+b", " a"], "\n"))
  })

  test("returns an empty string when nothing changes", () => {
    expect(unifiedDiff("same\nlines\n", "same\nlines\n")).toBe("")
  })

  test("keeps distant changes in separate hunks", () => {
    const before = Arr.join(
      ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"],
      "\n",
    )
    const after = Str.replace("nine", "NINE")(Str.replace("two", "TWO")(before))
    const diff = unifiedDiff(before, after)

    expect(Option.getOrNull(Str.match(/^@@/gmu)(diff))).toHaveLength(2)
    expect(diff).toContain("-two")
    expect(diff).toContain("+TWO")
    expect(diff).toContain("-nine")
    expect(diff).toContain("+NINE")
  })

  test("normalizes CRLF line endings", () => {
    expect(unifiedDiff("a\r\nb\r\n", "a\r\nB\r\n")).toBe(
      Arr.join(["@@ -1,2 +1,2 @@", " a", "-b", "+B"], "\n"),
    )
  })
})
