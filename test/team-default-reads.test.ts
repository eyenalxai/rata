import type { Handler } from "@test/fake-linear/model"
import type { Command as CliCommand } from "effect/cli"

import { rootProgram, lastJson, runCommand } from "@test/cli-harness"
import { makeFakeLinear } from "@test/fake-linear"
import { defaultViewer, readRequest } from "@test/fake-linear/model"
import { jsonResponse, summaryNode } from "@test/issue-fixtures"
import { describe, expect, test } from "bun:test"
import { Array as Arr, Option, Schema, String as Str } from "effect"

import { issueCommand } from "@/cli/issue"
import { labelCommand, projectCommand, teamCommand } from "@/cli/registry"

const team = {
  id: "00000000-0000-0000-0000-000000000001",
  key: "RAT",
  name: "Rata",
  timezone: "America/Los_Angeles",
}
const otherTeam = { id: "team-2", key: "OPS", name: "Operations", timezone: "America/New_York" }
const seed = [{ key: process.cwd(), team: "RAT", teamId: team.id }]

const ErrorEnvelope = Schema.Struct({
  error: Schema.Struct({
    code: Schema.String,
    message: Schema.String,
    hint: Schema.NullOr(Schema.String),
  }),
})

const errorOf = (lines: readonly string[]) =>
  Option.getOrThrow(Schema.decodeUnknownOption(ErrorEnvelope)(lastJson(lines))).error

const runProject = (handler: Handler, args: readonly string[], lines: string[]) =>
  runCommand(rootProgram(projectCommand), args, lines, seed, { http: handler })

const runProjectWith = (
  handler: Handler,
  args: readonly string[],
  lines: string[],
  repositories: readonly {
    readonly key: string
    readonly team?: string
    readonly teamId?: string
  }[],
) => runCommand(rootProgram(projectCommand), args, lines, repositories, { http: handler })

const runLabel = (handler: Handler, args: readonly string[], lines: string[]) =>
  runCommand(rootProgram(labelCommand), args, lines, seed, { http: handler })

const runLabelUnlinked = (handler: Handler, args: readonly string[], lines: string[]) =>
  runCommand(rootProgram(labelCommand), args, lines, [], { http: handler })

const runSearch = (handler: Handler, args: readonly string[], lines: string[]) =>
  runCommand(rootProgram(issueCommand), ["search", ...args], lines, seed, { http: handler })

const runIssueList = (handler: Handler, args: readonly string[], lines: string[]) =>
  runCommand(rootProgram(issueCommand), ["list", ...args], lines, seed, { http: handler })

const runWithRepositories = async (
  handler: Handler,
  spec: CliCommand.Command.Any,
  args: readonly string[],
  repositories: readonly {
    readonly key: string
    readonly team?: string
    readonly teamId?: string
  }[],
) => {
  const lines: string[] = []
  const exit = await runCommand(rootProgram(spec), args, lines, repositories, { http: handler })
  return { exit, lines }
}

const runProjectUnlinked = (handler: Handler, args: readonly string[], lines: string[]) =>
  runCommand(rootProgram(projectCommand), args, lines, [], { http: handler })

const runSearchUnlinked = (handler: Handler, args: readonly string[], lines: string[]) =>
  runCommand(rootProgram(issueCommand), ["search", ...args], lines, [], { http: handler })

describe("project list team default", () => {
  test("lists the projects of the linked team without --team", async () => {
    const projects = [
      {
        id: "project-1",
        name: "Tracker",
        progress: 0.5,
        status: { name: "Started" },
        trashed: false,
      },
    ]
    const fake = makeFakeLinear({ teams: [team], labels: [], projects })
    const lines: string[] = []
    await runProject(fake.handler, ["list", "--format", "json"], lines)

    expect(lastJson(lines)).toEqual({
      projects,
      pageInfo: { hasNextPage: false, endCursor: "project-1" },
    })
    const request = Option.getOrUndefined(
      Arr.findFirst(fake.requests, (entry) => Str.includes("query Projects")(entry.query)),
    )
    expect(request?.variables.filter).toEqual({
      accessibleTeams: { some: { id: { eq: "00000000-0000-0000-0000-000000000001" } } },
    })
  })

  test("lets --team override the linked team", async () => {
    const projects = [
      {
        id: "project-1",
        name: "Tracker",
        progress: 0.5,
        status: { name: "Started" },
        trashed: false,
      },
    ]
    const fake = makeFakeLinear({ teams: [team, otherTeam], labels: [], projects })
    const lines: string[] = []
    await runProject(fake.handler, ["list", "--team", "OPS", "--format", "json"], lines)

    const request = Option.getOrUndefined(
      Arr.findFirst(fake.requests, (entry) => Str.includes("query Projects")(entry.query)),
    )
    expect(request?.variables.filter).toEqual({
      accessibleTeams: { some: { id: { eq: "team-2" } } },
    })
  })

  test("fails without a link and without --team", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [], projects: [] })
    const lines: string[] = []
    const exit = await runProjectUnlinked(fake.handler, ["list"], lines)

    expect(lines).toContain("error: No team. Pass --team, or run `rata admin link`.")
    expect(exit.code).toBe(2)
  })

  test("fails not_found for a missing team UUID flag", async () => {
    const missingId = "11111111-1111-1111-1111-111111111111"
    const fake = makeFakeLinear({ teams: [team], labels: [], projects: [] })
    const lines: string[] = []
    const exit = await runProject(
      fake.handler,
      ["list", "--team", missingId, "--format", "json"],
      lines,
    )

    expect(exit.code).toBe(3)
    expect(lastJson(lines)).toMatchObject({ error: { code: "not_found" } })
    expect(
      Arr.some(fake.requests, (request) => Str.includes("query Projects")(request.query)),
    ).toBe(false)
  })

  test("rejects a legacy key-only link with the relink hint", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [], projects: [] })
    const lines: string[] = []
    const exit = await runProjectWith(fake.handler, ["list", "--format", "json"], lines, [
      { key: process.cwd(), team: "RAT" },
    ])

    const error = errorOf(lines)
    expect(exit.code).toBe(3)
    expect(error.code).toBe("not_found")
    expect(error.hint).toContain("rata admin link --team <key>")
  })
})

describe("label list team default", () => {
  test("lists the linked team's labels without --team", async () => {
    const labels = [
      {
        id: "label-1",
        name: "ready-for-agent",
        color: "#111111",
        teamId: "00000000-0000-0000-0000-000000000001",
      },
    ]
    const fake = makeFakeLinear({ teams: [team], labels })
    const lines: string[] = []
    await runLabel(fake.handler, ["list", "--format", "json"], lines)

    expect(lastJson(lines)).toEqual({
      labels: [{ id: "label-1", name: "ready-for-agent", color: "#111111" }],
      pageInfo: { hasNextPage: false, endCursor: "label-1" },
    })
    const request = Option.getOrUndefined(
      Arr.findFirst(fake.requests, (entry) => Str.includes("query Labels")(entry.query)),
    )
    expect(request?.variables).toEqual({
      teamId: "00000000-0000-0000-0000-000000000001",
      first: 50,
      after: null,
    })
  })

  test("lets --team override the linked team", async () => {
    const labels = [
      {
        id: "label-1",
        name: "ready-for-agent",
        color: "#111111",
        teamId: "00000000-0000-0000-0000-000000000001",
      },
      { id: "label-2", name: "bug", color: "#EB5757", teamId: "team-2" },
    ]
    const fake = makeFakeLinear({ teams: [team, otherTeam], labels })
    const lines: string[] = []
    await runLabel(fake.handler, ["list", "--team", "OPS", "--format", "json"], lines)

    const request = Option.getOrUndefined(
      Arr.findFirst(fake.requests, (entry) => Str.includes("query Labels")(entry.query)),
    )
    expect(request?.variables).toEqual({ teamId: "team-2", first: 50, after: null })
  })

  test("fails without a link and without --team", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    const exit = await runLabelUnlinked(fake.handler, ["list"], lines)

    expect(lines).toContain("error: No team. Pass --team, or run `rata admin link`.")
    expect(exit.code).toBe(2)
  })

  test("fails not_found for a missing team UUID flag", async () => {
    const missingId = "11111111-1111-1111-1111-111111111111"
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    const exit = await runLabel(
      fake.handler,
      ["list", "--team", missingId, "--format", "json"],
      lines,
    )

    expect(exit.code).toBe(3)
    expect(lastJson(lines)).toMatchObject({ error: { code: "not_found" } })
    expect(Arr.some(fake.requests, (request) => Str.includes("query Labels")(request.query))).toBe(
      false,
    )
  })
})

describe("linked team agreement", () => {
  const missing = [
    {
      key: process.cwd(),
      team: "GONE",
      teamId: "11111111-1111-1111-1111-111111111111",
    },
  ]

  test("admin commands and issue reads agree on a missing canonical team error", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [], projects: [] })
    const issue = await runWithRepositories(
      fake.handler,
      issueCommand,
      ["list", "--format", "json"],
      missing,
    )
    const label = await runWithRepositories(
      fake.handler,
      labelCommand,
      ["list", "--format", "json"],
      missing,
    )
    const project = await runWithRepositories(
      fake.handler,
      projectCommand,
      ["list", "--format", "json"],
      missing,
    )
    const teamShow = await runWithRepositories(
      fake.handler,
      teamCommand,
      ["show", "--format", "json"],
      missing,
    )

    const expected = errorOf(issue.lines)
    expect(expected).toEqual({
      code: "not_found",
      message: "No team with key GONE.",
      hint: "A team key and an issue identifier prefix can differ after a rename. Run `rata admin team list` to see the team keys, then run `rata admin link --team <key>` to repair the link.",
    })
    expect(errorOf(label.lines)).toEqual(expected)
    expect(errorOf(project.lines)).toEqual(expected)
    expect(errorOf(teamShow.lines)).toEqual(expected)
    expect([issue.exit.code, label.exit.code, project.exit.code, teamShow.exit.code]).toEqual([
      3, 3, 3, 3,
    ])
  })

  test("admin commands and issue reads agree on a legacy key-only link error", async () => {
    const legacy = [{ key: process.cwd(), team: "RAT" }]
    const fake = makeFakeLinear({ teams: [team], labels: [], projects: [] })
    const issue = await runWithRepositories(
      fake.handler,
      issueCommand,
      ["list", "--format", "json"],
      legacy,
    )
    const label = await runWithRepositories(
      fake.handler,
      labelCommand,
      ["list", "--format", "json"],
      legacy,
    )
    const project = await runWithRepositories(
      fake.handler,
      projectCommand,
      ["list", "--format", "json"],
      legacy,
    )
    const teamShow = await runWithRepositories(
      fake.handler,
      teamCommand,
      ["show", "--format", "json"],
      legacy,
    )

    const expected = errorOf(issue.lines)
    expect(expected.code).toBe("not_found")
    expect(expected.hint).toContain("rata admin link --team <key>")
    expect(errorOf(label.lines)).toEqual(expected)
    expect(errorOf(project.lines)).toEqual(expected)
    expect(errorOf(teamShow.lines)).toEqual(expected)
    expect([issue.exit.code, label.exit.code, project.exit.code, teamShow.exit.code]).toEqual([
      3, 3, 3, 3,
    ])
  })

  test("issue list rejects a missing team UUID flag instead of returning an empty list", async () => {
    const missingId = "11111111-1111-1111-1111-111111111111"
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    const exit = await runIssueList(fake.handler, ["--team", missingId, "--format", "json"], lines)

    const error = errorOf(lines)
    expect(exit.code).toBe(3)
    expect(error.code).toBe("not_found")
    expect(error.message).toBe(`No team with id ${missingId}.`)
  })

  test("label list repairs a canonical stale link and warns", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const errors: string[] = []
    const lines: string[] = []
    const exit = await runCommand(
      rootProgram(labelCommand),
      ["list", "--format", "json"],
      lines,
      [{ key: process.cwd(), team: "OLD", teamId: team.id }],
      { errors, http: fake.handler },
    )

    expect(exit.code).toBe(0)
    expect(errors).toEqual(["warning: The stored team key OLD is stale. Repaired the link to RAT."])
    expect(lastJson(lines)).toEqual({
      labels: [],
      pageInfo: { hasNextPage: false, endCursor: null },
    })
  })
})

describe("issue search pages", () => {
  test("prints pure JSON for the linked team", async () => {
    const variables: Record<string, unknown>[] = []
    const handler: Handler = (request) => {
      const body = readRequest(request)
      if (Str.includes("query Viewer")(body.query)) {
        return jsonResponse({ data: { viewer: defaultViewer } })
      }
      if (
        Str.includes("query TeamByKey")(body.query) ||
        Str.includes("query TeamById")(body.query)
      ) {
        return jsonResponse({
          data: { teams: { nodes: [team], pageInfo: { hasNextPage: false, endCursor: null } } },
        })
      }
      if (Str.includes("query TeamStates")(body.query)) {
        return jsonResponse({
          data: {
            team: { states: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } },
          },
        })
      }
      if (Str.includes("query TeamLabels")(body.query)) {
        return jsonResponse({
          data: { issueLabels: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } },
        })
      }
      if (Str.includes("query TeamMembers")(body.query)) {
        return jsonResponse({
          data: {
            team: { members: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } },
          },
        })
      }
      if (Str.includes("query IssuePriorityValues")(body.query)) {
        return jsonResponse({ data: { issuePriorityValues: [] } })
      }
      variables.push(body.variables)
      return jsonResponse({
        data: {
          searchIssues: {
            nodes: [summaryNode("RAT-1")],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      })
    }

    const lines: string[] = []
    await runSearch(handler, ["login", "--limit", "1", "--format", "json"], lines)
    expect(lines).toHaveLength(1)
    expect(lastJson(lines)).toEqual({
      issues: [expect.objectContaining({ identifier: "RAT-1" })],
      pageInfo: { hasNextPage: false, endCursor: null },
    })
    expect(variables[0]).toEqual({
      term: "login",
      filter: { team: { id: { eq: "00000000-0000-0000-0000-000000000001" } } },
      first: 1,
      after: null,
    })
  })

  test("fails without a link and without --team", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    const exit = await runSearchUnlinked(fake.handler, ["login"], lines)

    expect(lines).toContain("error: No team. Pass --team, or run `rata admin link`.")
    expect(exit.code).toBe(2)
  })
})
