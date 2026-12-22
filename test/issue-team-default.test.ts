import type { HttpClientRequest } from "effect/http"

import { lastJson, runIssue } from "@test/cli-harness"
import { jsonResponse, pageInfo, readBody, withTeamLookup } from "@test/issue-fixtures"
import { describe, expect, test } from "bun:test"

import type { JsonObject } from "@/domain/json"

const emptyIssues = (): Response => jsonResponse({ data: { issues: { nodes: [], pageInfo } } })

const emptySearch = (): Response =>
  jsonResponse({ data: { searchIssues: { nodes: [], pageInfo } } })

describe("issue search team default", () => {
  test("lets --team override the linked team", async () => {
    const captured: JsonObject[] = []
    const handler = (request: HttpClientRequest.HttpClientRequest): Response => {
      captured.push(readBody(request).variables)
      return emptySearch()
    }

    const lines: string[] = []
    const exit = await runIssue(
      withTeamLookup(handler),
      ["search", "login", "--team", "OPS", "--format", "json"],
      lines,
    )

    expect(exit.code).toBe(0)
    expect(lastJson(lines)).toEqual({ issues: [], pageInfo })
    expect(captured[0]?.filter).toEqual({
      team: { id: { eq: "00000000-0000-0000-0000-000000000002" } },
    })
  })
})

describe("issue list team default", () => {
  test("filters by the linked team when no team is passed", async () => {
    const captured: JsonObject[] = []
    const handler = (request: HttpClientRequest.HttpClientRequest): Response => {
      captured.push(readBody(request).variables)
      return emptyIssues()
    }

    const lines: string[] = []
    const exit = await runIssue(withTeamLookup(handler), ["list", "--format", "json"], lines)

    expect(exit.code).toBe(0)
    expect(lastJson(lines)).toEqual({ issues: [], pageInfo })
    expect(captured[0]?.filter).toEqual({
      team: { id: { eq: "00000000-0000-0000-0000-000000000001" } },
    })
  })

  test("lets --team override the linked team", async () => {
    const captured: JsonObject[] = []
    const handler = (request: HttpClientRequest.HttpClientRequest): Response => {
      captured.push(readBody(request).variables)
      return emptyIssues()
    }

    const lines: string[] = []
    const exit = await runIssue(
      withTeamLookup(handler),
      ["list", "--team", "OPS", "--format", "json"],
      lines,
    )

    expect(exit.code).toBe(0)
    expect(lastJson(lines)).toEqual({ issues: [], pageInfo })
    expect(captured[0]?.filter).toEqual({
      team: { id: { eq: "00000000-0000-0000-0000-000000000002" } },
    })
  })

  test("fails not_found for a missing team UUID flag", async () => {
    const missingId = "11111111-1111-1111-1111-111111111111"
    const lines: string[] = []
    const exit = await runIssue(
      withTeamLookup(() => {
        throw new Error("a missing team must fail before reading issues")
      }),
      ["list", "--team", missingId, "--format", "json"],
      lines,
    )

    expect(exit.code).toBe(3)
    expect(lastJson(lines)).toMatchObject({
      error: { code: "not_found", message: `No team with id ${missingId}.` },
    })
  })

  test("fails without a link and without a team", async () => {
    const lines: string[] = []
    const exit = await runIssue(emptyIssues, ["list", "--format", "json"], lines, [])

    expect(exit.code).toBe(2)
    expect(lastJson(lines)).toMatchObject({
      error: {
        code: "not_linked",
        message: "No team. Pass --team, or run `rata admin link`.",
      },
    })
  })
})
