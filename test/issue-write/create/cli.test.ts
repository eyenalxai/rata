import { lastJson, runIssue, runRoot } from "@test/cli-harness"
import { inputOf } from "@test/fake-linear/model"
import { jsonResponse } from "@test/issue-fixtures"
import {
  issueCreated,
  makeRecorder,
  requestOf,
  teamDetailResponse,
} from "@test/issue-write/fixtures"
import { describe, expect, test } from "bun:test"
import { Array as Arr, String as Str } from "effect"

const handler = (users: readonly string[] = []) => {
  const recorder = makeRecorder((request) => {
    const detail = teamDetailResponse(request)
    if (detail !== undefined) {
      return detail
    }
    if (Str.includes("query UserById")(request.query)) {
      const id = request.variables.id
      const nodes = typeof id === "string" && users.includes(id) ? [{ id }] : []
      return jsonResponse({ data: { users: { nodes } } })
    }
    if (Str.includes("mutation CreateIssue")(request.query)) {
      return issueCreated()
    }
    return jsonResponse({ errors: [{ message: `Unexpected query: ${request.query}` }] }, 400)
  })
  return recorder
}

const create = (args: readonly string[], lines: string[]) =>
  runIssue(handler().handler, ["create", ...args], lines)

describe("issue create", () => {
  test("returns the issue and the write result", async () => {
    const recorder = handler()
    const lines: string[] = []
    const exit = await runIssue(
      recorder.handler,
      ["create", "--title", "Fix login", "--team", "RAT", "--format", "json"],
      lines,
    )

    expect(lastJson(lines)).toMatchObject({
      issue: { identifier: "RAT-1", title: "Title RAT-1" },
      result: {
        action: "create",
        status: "updated",
        changed: ["issue"],
        dryRun: false,
        snapshot: null,
        actions: [
          {
            action: "create",
            target: "new",
            status: "updated",
          },
        ],
      },
    })
    expect(
      Arr.filter(recorder.requests, (request) =>
        Str.includes("mutation CreateIssue")(request.query),
      ),
    ).toHaveLength(1)
    expect(exit.code).toBe(0)
  })

  test("a dry run returns the plan and writes nothing", async () => {
    const recorder = handler()
    const lines: string[] = []
    await runIssue(
      recorder.handler,
      ["create", "--title", "Fix login", "--team", "RAT", "--dry-run", "--format", "json"],
      lines,
    )

    expect(lastJson(lines)).toMatchObject({
      issue: null,
      result: {
        action: "create",
        status: "updated",
        dryRun: true,
        changed: ["issue"],
        actions: [{ action: "create", target: "new", status: "updated" }],
      },
    })
    expect(
      Arr.some(recorder.requests, (request) => Str.includes("mutation CreateIssue")(request.query)),
    ).toBe(false)
  })

  test("selects fields from the issue and the result", async () => {
    const lines: string[] = []
    await create(
      [
        "--title",
        "Fix login",
        "--team",
        "RAT",
        "--format",
        "json",
        "--select",
        "issue.identifier,result.status",
      ],
      lines,
    )

    expect(lastJson(lines)).toEqual({
      issue: { identifier: "RAT-1" },
      result: { status: "updated" },
    })
  })

  test("rejects --assignee alice before CreateIssue", async () => {
    const recorder = handler()
    const lines: string[] = []
    const exit = await runIssue(
      recorder.handler,
      [
        "create",
        "--title",
        "Fix login",
        "--team",
        "RAT",
        "--assignee",
        "alice",
        "--format",
        "json",
      ],
      lines,
    )

    expect(exit.code).toBe(2)
    expect(lastJson(lines)).toMatchObject({ error: { code: "validation" } })
    expect(
      Arr.some(recorder.requests, (request) => Str.includes("mutation CreateIssue")(request.query)),
    ).toBe(false)
  })

  test("rejects an unknown assignee UUID before CreateIssue", async () => {
    const recorder = handler()
    const lines: string[] = []
    const exit = await runIssue(
      recorder.handler,
      [
        "create",
        "--title",
        "Fix login",
        "--team",
        "RAT",
        "--assignee",
        "00000000-0000-4000-8000-000000000000",
        "--format",
        "json",
      ],
      lines,
    )

    expect(exit.code).toBe(3)
    expect(lastJson(lines)).toMatchObject({ error: { code: "not_found" } })
    expect(
      Arr.some(recorder.requests, (request) => Str.includes("mutation CreateIssue")(request.query)),
    ).toBe(false)
  })

  test("sends a user UUID after checking the user exists", async () => {
    const uuid = "5f0c1f2a-3b4c-4d5e-8f90-1234567890ab"
    const recorder = handler([uuid])
    const lines: string[] = []
    const exit = await runIssue(
      recorder.handler,
      ["create", "--title", "Fix login", "--team", "RAT", "--assignee", uuid, "--format", "json"],
      lines,
    )

    expect(exit.code).toBe(0)
    expect(inputOf(requestOf(recorder, "mutation CreateIssue")?.variables ?? {})).toMatchObject({
      assigneeId: uuid,
    })
  })

  test("rejects --json", async () => {
    const lines: string[] = []
    const exit = await runRoot(
      handler().handler,
      ["issue", "create", "--title", "Fix login", "--team", "RAT", "--json"],
      lines,
    )

    expect(exit.code).toBe(2)
    expect(lastJson(lines)).toMatchObject({
      error: {
        code: "usage",
        message: "The --json and --fields flags are not supported by issue writes.",
      },
    })
  })

  test("rejects --fields", async () => {
    const lines: string[] = []
    const exit = await runRoot(
      handler().handler,
      ["issue", "create", "--title", "Fix login", "--team", "RAT", "--fields", "identifier"],
      lines,
    )

    expect(exit.code).toBe(2)
    expect(lastJson(lines)).toMatchObject({
      error: {
        code: "usage",
        message: "The --json and --fields flags are not supported by issue writes.",
      },
    })
  })
})
