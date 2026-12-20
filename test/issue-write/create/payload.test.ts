import type { FakeProject } from "@test/fake-linear/model"

import { lastJson, runIssue } from "@test/cli-harness"
import { inputOf } from "@test/fake-linear/model"
import { jsonResponse, pageInfo, viewer } from "@test/issue-fixtures"
import {
  issueCreated,
  makeRecorder,
  requestOf,
  team,
  teamDetailResponse,
} from "@test/issue-write/fixtures"
import { describe, expect, test } from "bun:test"
import { Array as Arr, Stream, String as Str } from "effect"

const tracker: FakeProject = {
  id: "p1",
  name: "Tracker",
  progress: 0,
  status: { name: "Started" },
  trashed: false,
}

const withTrashed = (project: FakeProject) => ({ ...project, trashed: project.trashed ?? null })

const handler = (projects: readonly FakeProject[] = [tracker]) =>
  makeRecorder((request) => {
    const detail = teamDetailResponse(request, {
      labels: [
        {
          id: "l1",
          name: "ready-for-agent",
          color: "#111111",
          teamId: "00000000-0000-0000-0000-000000000001",
        },
      ],
    })
    if (detail !== undefined) {
      return detail
    }
    if (Str.includes("query TeamByKey")(request.query)) {
      return jsonResponse({ data: { teams: { nodes: [team], pageInfo } } })
    }
    if (Str.includes("query IssueId")(request.query)) {
      return jsonResponse({ data: { issue: { id: "i-parent" } } })
    }
    if (Str.includes("query Projects")(request.query)) {
      return jsonResponse({
        data: {
          projects: {
            nodes: Arr.map(projects, withTrashed),
            pageInfo,
          },
        },
      })
    }
    if (Str.includes("query ProjectById")(request.query)) {
      const id = request.variables.id
      return jsonResponse({
        data: {
          projects: {
            nodes: Arr.map(
              Arr.filter(projects, (project) => project.id === id),
              withTrashed,
            ),
          },
        },
      })
    }
    if (Str.includes("query Viewer")(request.query)) {
      return jsonResponse({ data: { viewer } })
    }
    if (Str.includes("query AvailableLabels")(request.query)) {
      return jsonResponse({
        data: {
          issueLabels: {
            nodes: [{ id: "l1", name: "ready-for-agent", color: "#111111" }],
            pageInfo,
          },
        },
      })
    }
    if (Str.includes("mutation CreateIssue")(request.query)) {
      return issueCreated()
    }
    return jsonResponse({ errors: [{ message: `Unexpected query: ${request.query}` }] }, 400)
  })

describe("issue create payload", () => {
  test("resolves every option to an id and sends one input object", async () => {
    const recorder = handler()
    const lines: string[] = []
    await runIssue(
      recorder.handler,
      [
        "create",
        "--title",
        "Fix login",
        "--team",
        "RAT",
        "--label",
        "ready-for-agent",
        "--state",
        "Todo",
        "--parent",
        "RAT-0",
        "--project",
        "Tracker",
        "--assignee",
        "me",
        "--priority",
        "high",
        "--body-file",
        "-",
        "--format",
        "json",
      ],
      lines,
      undefined,
      { stdio: { stdin: Stream.make(new TextEncoder().encode("The body.")) } },
    )

    const create = requestOf(recorder, "mutation CreateIssue")
    expect(lastJson(lines)).toMatchObject({ issue: { identifier: "RAT-1" } })
    expect(inputOf(create?.variables ?? {})).toEqual({
      teamId: "00000000-0000-0000-0000-000000000001",
      title: "Fix login",
      description: "The body.",
      labelIds: ["l1"],
      stateId: "s-todo",
      parentId: "i-parent",
      projectId: "p1",
      assigneeId: "u1",
      priority: 2,
    })
  })

  test("omits an empty body from the create input", async () => {
    const recorder = handler()
    const lines: string[] = []
    await runIssue(
      recorder.handler,
      ["create", "--title", "No body", "--team", "RAT", "--body-file", "-", "--format", "json"],
      lines,
      undefined,
      { stdio: { stdin: Stream.make(new TextEncoder().encode("")) } },
    )

    const create = requestOf(recorder, "mutation CreateIssue")
    expect(inputOf(create?.variables ?? {})).toEqual({
      teamId: "00000000-0000-0000-0000-000000000001",
      title: "No body",
    })
  })

  test("fails on two live projects with the same name before CreateIssue", async () => {
    const recorder = handler([
      tracker,
      { id: "p2", name: "tracker", progress: 0, status: { name: "Backlog" } },
    ])
    const lines: string[] = []
    const exit = await runIssue(
      recorder.handler,
      [
        "create",
        "--title",
        "Fix login",
        "--team",
        "RAT",
        "--project",
        "Tracker",
        "--format",
        "json",
      ],
      lines,
    )

    expect(exit.code).toBe(2)
    expect(lastJson(lines)).toMatchObject({
      error: {
        code: "ambiguous",
        message: "More than one live project is named Tracker. Pass the project UUID instead.",
      },
    })
    expect(requestOf(recorder, "mutation CreateIssue")).toBeUndefined()
  })

  test("fails on a trashed project name before CreateIssue", async () => {
    const recorder = handler([{ ...tracker, trashed: true }])
    const lines: string[] = []
    const exit = await runIssue(
      recorder.handler,
      [
        "create",
        "--title",
        "Fix login",
        "--team",
        "RAT",
        "--project",
        "Tracker",
        "--format",
        "json",
      ],
      lines,
    )

    expect(exit.code).toBe(4)
    expect(lastJson(lines)).toMatchObject({
      error: {
        code: "conflict",
        message:
          "The project Tracker (p1) is in the trash. Run `rata admin project restore` to bring it back.",
      },
    })
    expect(requestOf(recorder, "mutation CreateIssue")).toBeUndefined()
  })

  test("fails on an unknown project UUID before CreateIssue", async () => {
    const uuid = "0f8fad5b-d9cb-469f-a165-70867728950e"
    const recorder = handler([])
    const lines: string[] = []
    const exit = await runIssue(
      recorder.handler,
      ["create", "--title", "Fix login", "--team", "RAT", "--project", uuid, "--format", "json"],
      lines,
    )

    expect(exit.code).toBe(3)
    expect(lastJson(lines)).toMatchObject({
      error: {
        code: "not_found",
        message: `No project with id ${uuid}. Run \`rata admin project list\` to see the projects.`,
      },
    })
    expect(requestOf(recorder, "mutation CreateIssue")).toBeUndefined()
  })

  test("resolves a project UUID to its id before CreateIssue", async () => {
    const uuid = "0f8fad5b-d9cb-469f-a165-70867728950e"
    const recorder = handler([{ ...tracker, id: uuid }])
    const lines: string[] = []
    const exit = await runIssue(
      recorder.handler,
      ["create", "--title", "Fix login", "--team", "RAT", "--project", uuid, "--format", "json"],
      lines,
    )

    expect(exit.code).toBe(0)
    expect(inputOf(requestOf(recorder, "mutation CreateIssue")?.variables ?? {})).toMatchObject({
      projectId: uuid,
    })
  })
})
