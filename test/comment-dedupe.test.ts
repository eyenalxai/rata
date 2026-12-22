import { describe, expect, test } from "bun:test"

import { dedupeCommentId } from "@/domain/comment"
import { issueId } from "@/domain/id"

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u

describe("dedupeCommentId", () => {
  test("matches the sha256 vector with the version and variant bits set", () => {
    expect(String(dedupeCommentId(issueId("i1"), "k"))).toBe("89835727-7197-4c5a-bd2f-9d2c7c3db8f5")
  })

  test("is a UUIDv4", () => {
    expect(dedupeCommentId(issueId("i1"), "handoff")).toMatch(uuidV4)
    expect(dedupeCommentId(issueId("i2"), "handoff")).toMatch(uuidV4)
  })

  test("derives the same id from uppercase and lowercase issue ids", () => {
    expect(
      String(dedupeCommentId(issueId("5F0C1F2A-3B4C-4D5E-8F90-1234567890AB"), "handoff")),
    ).toBe(String(dedupeCommentId(issueId("5f0c1f2a-3b4c-4d5e-8f90-1234567890ab"), "handoff")))
  })

  test("changes with the issue and with the key", () => {
    const base = dedupeCommentId(issueId("i1"), "handoff")
    expect(dedupeCommentId(issueId("i2"), "handoff")).not.toBe(base)
    expect(dedupeCommentId(issueId("i1"), "other")).not.toBe(base)
  })
})
