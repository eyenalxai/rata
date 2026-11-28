import type { Handler } from "@test/fake-linear/model"

import { cliLayer, lastJson } from "@test/cli-harness"
import { commandRoot } from "@test/cli-root"
import { makeFakeLinear } from "@test/fake-linear"
import { defaultViewer, readRequest } from "@test/fake-linear/model"
import { jsonResponse, summaryNode } from "@test/issue-fixtures"
import { describe, expect, test } from "bun:test"
import { Effect } from "effect"

import { issueCommand } from "@/cli/issue"
import { labelCommand, projectCommand } from "@/cli/registry"
import { runCli } from "@/cli/runner"

const team = {
  id: "00000000-0000-0000-0000-000000000001",
  key: "RAT",
  name: "Rata",
  timezone: "America/Los_Angeles",
}
const otherTeam = { id: "team-2", key: "OPS", name: "Operations", timezone: "America/New_York" }
const seed = [{ key: process.cwd(), team: "RAT" }]

const runProject = (handler: Handler, args: readonly string[], lines: string[]) =>
  commandRoot(projectCommand).pipe(
    Effect.flatMap((root) => runCli("test", root)),
    Effect.provide(cliLayer(handler, args, lines, seed)),
    Effect.runPromise,
  )

const runLabel = (handler: Handler, args: readonly string[], lines: string[]) =>
  commandRoot(labelCommand).pipe(
    Effect.flatMap((root) => runCli("test", root)),
    Effect.provide(cliLayer(handler, args, lines, seed)),
    Effect.runPromise,
  )

const runLabelUnlinked = (handler: Handler, args: readonly string[], lines: string[]) =>
  commandRoot(labelCommand).pipe(
    Effect.flatMap((root) => runCli("test", root)),
    Effect.provide(cliLayer(handler, args, lines)),
    Effect.runPromise,
  )

const runSearch = (handler: Handler, args: readonly string[], lines: string[]) =>
  commandRoot(issueCommand).pipe(
    Effect.flatMap((root) => runCli("test", root)),
    Effect.provide(cliLayer(handler, ["search", ...args], lines, seed)),
    Effect.runPromise,
  )

const runProjectUnlinked = (handler: Handler, args: readonly string[], lines: string[]) =>
  commandRoot(projectCommand).pipe(
    Effect.flatMap((root) => runCli("test", root)),
    Effect.provide(cliLayer(handler, args, lines)),
    Effect.runPromise,
  )

const runSearchUnlinked = (handler: Handler, args: readonly string[], lines: string[]) =>
  commandRoot(issueCommand).pipe(
    Effect.flatMap((root) => runCli("test", root)),
    Effect.provide(cliLayer(handler, ["search", ...args], lines)),
    Effect.runPromise,
  )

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
    const request = fake.requests.find((entry) => entry.query.includes("query Projects"))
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

    const request = fake.requests.find((entry) => entry.query.includes("query Projects"))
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
    const request = fake.requests.find((entry) => entry.query.includes("query Labels"))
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

    const request = fake.requests.find((entry) => entry.query.includes("query Labels"))
    expect(request?.variables).toEqual({ teamId: "team-2", first: 50, after: null })
  })

  test("fails without a link and without --team", async () => {
    const fake = makeFakeLinear({ teams: [team], labels: [] })
    const lines: string[] = []
    const exit = await runLabelUnlinked(fake.handler, ["list"], lines)

    expect(lines).toContain("error: No team. Pass --team, or run `rata admin link`.")
    expect(exit.code).toBe(2)
  })
})

describe("issue search pages", () => {
  test("prints pure JSON for the linked team", async () => {
    const variables: Record<string, unknown>[] = []
    const handler: Handler = (request) => {
      const body = readRequest(request)
      if (body.query.includes("query Viewer")) {
        return jsonResponse({ data: { viewer: defaultViewer } })
      }
      if (body.query.includes("query TeamByKey")) {
        return jsonResponse({
          data: { teams: { nodes: [team], pageInfo: { hasNextPage: false, endCursor: null } } },
        })
      }
      if (body.query.includes("query TeamStates")) {
        return jsonResponse({
          data: {
            team: { states: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } },
          },
        })
      }
      if (body.query.includes("query TeamLabels")) {
        return jsonResponse({
          data: { issueLabels: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } },
        })
      }
      if (body.query.includes("query TeamMembers")) {
        return jsonResponse({
          data: {
            team: { members: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } },
          },
        })
      }
      if (body.query.includes("query IssuePriorityValues")) {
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
