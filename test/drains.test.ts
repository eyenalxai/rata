import { runIssue } from "@test/cli-harness"
import { inputOf } from "@test/fake-linear/model"
import { jsonResponse, pageInfo } from "@test/issue-fixtures"
import { issueCreated, makeRecorder, requestOf, team } from "@test/issue-write/fixtures"
import { describe, expect, test } from "bun:test"
import { Array as Arr, String as Str } from "effect"

const createHandler = () =>
  makeRecorder((request) => {
    if (Str.includes("query TeamByKey")(request.query)) {
      return jsonResponse({ data: { teams: { nodes: [team], pageInfo } } })
    }
    if (Str.includes("query TeamById")(request.query)) {
      return jsonResponse({ data: { teams: { nodes: [team], pageInfo } } })
    }
    if (Str.includes("query TeamLabels")(request.query)) {
      return jsonResponse({ data: { issueLabels: { nodes: [], pageInfo } } })
    }
    if (Str.includes("query TeamMembers")(request.query)) {
      return jsonResponse({ data: { team: { members: { nodes: [], pageInfo } } } })
    }
    if (Str.includes("query IssuePriorityValues")(request.query)) {
      return jsonResponse({ data: { issuePriorityValues: [] } })
    }
    if (Str.includes("query TeamStates")(request.query)) {
      return request.variables.after === null
        ? jsonResponse({
            data: {
              team: {
                states: {
                  nodes: [{ id: "s-backlog", name: "Backlog", type: "backlog", position: 0 }],
                  pageInfo: { hasNextPage: true, endCursor: "s-backlog" },
                },
              },
            },
          })
        : jsonResponse({
            data: {
              team: {
                states: {
                  nodes: [{ id: "s-todo", name: "Todo", type: "unstarted", position: 1 }],
                  pageInfo,
                },
              },
            },
          })
    }
    if (Str.includes("query Projects")(request.query)) {
      return request.variables.after === null
        ? jsonResponse({
            data: {
              projects: {
                nodes: [
                  {
                    id: "p-other",
                    name: "Other",
                    progress: 0,
                    status: { name: "Backlog" },
                    trashed: null,
                  },
                ],
                pageInfo: { hasNextPage: true, endCursor: "p-other" },
              },
            },
          })
        : jsonResponse({
            data: {
              projects: {
                nodes: [
                  {
                    id: "p1",
                    name: "Tracker",
                    progress: 0,
                    status: { name: "Started" },
                    trashed: null,
                  },
                ],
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

describe("create drains", () => {
  test("finds the state and the project on the next page", async () => {
    const recorder = createHandler()
    const lines: string[] = []
    await runIssue(
      recorder.handler,
      [
        "create",
        "--title",
        "T",
        "--team",
        "RAT",
        "--state",
        "Todo",
        "--project",
        "Tracker",
        "--format",
        "json",
      ],
      lines,
    )

    expect(inputOf(requestOf(recorder, "mutation CreateIssue")?.variables ?? {})).toEqual({
      teamId: "00000000-0000-0000-0000-000000000001",
      title: "T",
      stateId: "s-todo",
      projectId: "p1",
    })
    const statePages = Arr.filter(recorder.requests, (request) =>
      Str.includes("query TeamStates")(request.query),
    )
    expect(statePages[1]?.variables).toEqual({
      teamId: "00000000-0000-0000-0000-000000000001",
      first: 50,
      after: "s-backlog",
    })
    const projectPages = Arr.filter(recorder.requests, (request) =>
      Str.includes("query Projects")(request.query),
    )
    expect(projectPages[1]?.variables).toEqual({
      first: 50,
      after: "p-other",
      includeArchived: false,
    })
  })
})
