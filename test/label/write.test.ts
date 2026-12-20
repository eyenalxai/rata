import type { Handler } from "@test/fake-linear/model"

import { rootProgram, lastJson, runCommand } from "@test/cli-harness"
import { inputOf } from "@test/fake-linear/model"
import { jsonResponse, pageInfo } from "@test/issue-fixtures"
import { makeRecorder, requestOf, team } from "@test/issue-write/fixtures"
import { describe, expect, test } from "bun:test"
import { Array as Arr, String as Str } from "effect"

import { labelCommand } from "@/cli/registry"

const runLabel = (
  handler: Handler,
  args: readonly string[],
  lines: string[],
  repositories: { key: string; team?: string; teamId?: string }[] = [
    { key: process.cwd(), team: "RAT", teamId: "00000000-0000-0000-0000-000000000001" },
  ],
) => runCommand(rootProgram(labelCommand), args, lines, repositories, { http: handler })

const isTeamLookup = (query: string): boolean =>
  Str.includes("query TeamByKey")(query) || Str.includes("query TeamById")(query)

const createHandler = (existing: readonly { id: string; name: string; color: string }[] = []) =>
  makeRecorder((request) => {
    if (isTeamLookup(request.query)) {
      return jsonResponse({ data: { teams: { nodes: [team], pageInfo } } })
    }
    if (Str.includes("query AvailableLabels")(request.query)) {
      return jsonResponse({ data: { issueLabels: { nodes: existing, pageInfo } } })
    }
    if (Str.includes("mutation CreateLabel")(request.query)) {
      const input = inputOf(request.variables)
      return jsonResponse({
        data: {
          issueLabelCreate: {
            success: true,
            issueLabel: {
              id: "label-9",
              name: input.name,
              color: typeof input.color === "string" ? input.color : "#5E6AD2",
            },
          },
        },
      })
    }
    return jsonResponse({ errors: [{ message: `Unexpected query: ${request.query}` }] }, 400)
  })

const createFailureHandler = () =>
  makeRecorder((request) => {
    if (isTeamLookup(request.query)) {
      return jsonResponse({ data: { teams: { nodes: [team], pageInfo } } })
    }
    if (Str.includes("query AvailableLabels")(request.query)) {
      return jsonResponse({ data: { issueLabels: { nodes: [], pageInfo } } })
    }
    if (Str.includes("mutation CreateLabel")(request.query)) {
      return jsonResponse({ data: { issueLabelCreate: { success: false, issueLabel: null } } })
    }
    return jsonResponse({ errors: [{ message: `Unexpected query: ${request.query}` }] }, 400)
  })

const createRaceHandler = (
  existingAfterRead: readonly { id: string; name: string; color: string }[],
  conflict: () => Response,
) => {
  let reads = 0
  return makeRecorder((request) => {
    if (isTeamLookup(request.query)) {
      return jsonResponse({ data: { teams: { nodes: [team], pageInfo } } })
    }
    if (Str.includes("query AvailableLabels")(request.query)) {
      reads += 1
      return jsonResponse({
        data: { issueLabels: { nodes: reads === 1 ? [] : existingAfterRead, pageInfo } },
      })
    }
    if (Str.includes("mutation CreateLabel")(request.query)) {
      return conflict()
    }
    return jsonResponse({ errors: [{ message: `Unexpected query: ${request.query}` }] }, 400)
  })
}

describe("rata admin label create", () => {
  test("creates a team label with a normalized color", async () => {
    const recorder = createHandler()
    const lines: string[] = []
    await runLabel(
      recorder.handler,
      ["create", "--team", "RAT", "--name", "bug", "--color", "eb5757", "--format", "json"],
      lines,
    )
    expect(requestOf(recorder, "mutation CreateLabel")?.variables).toEqual({
      input: { name: "bug", color: "#eb5757", teamId: "00000000-0000-0000-0000-000000000001" },
    })
    expect(lastJson(lines)).toEqual({
      label: { id: "label-9", name: "bug", color: "#eb5757" },
      created: true,
    })
  })

  test("fails on a duplicate with the existing casing and the flag hint", async () => {
    const recorder = createHandler([{ id: "label-2", name: "Bug", color: "#EB5757" }])
    const lines: string[] = []
    const exit = await runLabel(
      recorder.handler,
      ["create", "--team", "RAT", "--name", "bug"],
      lines,
    )
    expect(lines).toContain("error: The label `Bug` already exists.")
    expect(lines).toContain(
      "hint: Labels resolve case-insensitively; use `Bug`, or pass `--if-not-exists`.",
    )
    expect(requestOf(recorder, "mutation CreateLabel")).toBeUndefined()
    expect(exit.code).toBe(4)
  })

  test("maps a failed payload to conflict and the label hint", async () => {
    const recorder = createFailureHandler()
    const lines: string[] = []
    const exit = await runLabel(
      recorder.handler,
      ["create", "--team", "RAT", "--name", "bug", "--format", "json"],
      lines,
    )
    expect(lastJson(lines)).toMatchObject({
      error: {
        code: "conflict",
        message: "Linear did not create the label bug.",
        hint: "Check the label name, or pass `--if-not-exists`.",
      },
    })
    expect(exit.code).toBe(4)
  })

  test("recovers from a failed create payload when --if-not-exists finds the winner", async () => {
    const existing = { id: "label-2", name: "Bug", color: "#EB5757" }
    const recorder = createRaceHandler([existing], () =>
      jsonResponse({ data: { issueLabelCreate: { success: false, issueLabel: null } } }),
    )
    const lines: string[] = []
    await runLabel(
      recorder.handler,
      ["create", "--team", "RAT", "--name", "bug", "--if-not-exists", "--format", "json"],
      lines,
    )
    expect(lastJson(lines)).toEqual({ label: existing, created: false })
    expect(requestOf(recorder, "mutation CreateLabel")).toBeDefined()
    expect(
      Arr.filter(recorder.requests, (request) =>
        Str.includes("query AvailableLabels")(request.query),
      ),
    ).toHaveLength(2)
  })

  test("recovers from a GraphQL conflict when --if-not-exists finds the winner", async () => {
    const existing = { id: "label-2", name: "Bug", color: "#EB5757" }
    const recorder = createRaceHandler([existing], () =>
      jsonResponse({ errors: [{ message: "Duplicate label name: bug" }] }),
    )
    const lines: string[] = []
    await runLabel(
      recorder.handler,
      ["create", "--team", "RAT", "--name", "bug", "--if-not-exists", "--format", "json"],
      lines,
    )
    expect(lastJson(lines)).toEqual({ label: existing, created: false })
  })

  test("returns not_found when --if-not-exists recovery finds no label", async () => {
    const recorder = createRaceHandler([], () =>
      jsonResponse({ errors: [{ message: "Duplicate label name: bug" }] }),
    )
    const lines: string[] = []
    const exit = await runLabel(
      recorder.handler,
      ["create", "--team", "RAT", "--name", "bug", "--if-not-exists", "--format", "json"],
      lines,
    )
    expect(lastJson(lines)).toMatchObject({ error: { code: "not_found" } })
    expect(Arr.join(lines, "\n")).toContain("No label named bug")
    expect(exit.code).toBe(3)
  })

  test("returns the existing label with --if-not-exists", async () => {
    const recorder = createHandler([{ id: "label-2", name: "Bug", color: "#EB5757" }])
    const lines: string[] = []
    await runLabel(
      recorder.handler,
      ["create", "--team", "RAT", "--name", "bug", "--if-not-exists", "--format", "json"],
      lines,
    )
    expect(lastJson(lines)).toEqual({
      label: { id: "label-2", name: "Bug", color: "#EB5757" },
      created: false,
    })
    expect(requestOf(recorder, "mutation CreateLabel")).toBeUndefined()
  })

  test("uses the repository team and omits a missing color", async () => {
    const recorder = createHandler()
    const lines: string[] = []
    await runLabel(recorder.handler, ["create", "--name", "bug"], lines)
    expect(requestOf(recorder, "mutation CreateLabel")?.variables).toEqual({
      input: { name: "bug", teamId: "00000000-0000-0000-0000-000000000001" },
    })
    expect(lines).toContain("Created label bug.")
  })

  test("rejects an invalid color before any request", async () => {
    const recorder = createHandler()
    const lines: string[] = []
    const exit = await runLabel(
      recorder.handler,
      ["create", "--name", "bug", "--color", "red"],
      lines,
    )
    expect(lines).toContain("error: Expected a 6-digit hex color like #EB5757, got red.")
    expect(recorder.requests).toHaveLength(0)
    expect(exit.code).toBe(2)
  })

  test("fails without a team when the repository has no team", async () => {
    const recorder = createHandler()
    const lines: string[] = []
    const exit = await runLabel(recorder.handler, ["create", "--name", "bug"], lines, [])
    expect(lines).toContain("error: No team. Pass --team, or run `rata admin link`.")
    expect(recorder.requests).toHaveLength(0)
    expect(exit.code).toBe(2)
  })
})

const bug = { id: "label-2", name: "bug", color: "#EB5757" }

const editHandler = () =>
  makeRecorder((request) => {
    if (Str.includes("query TeamByKey")(request.query)) {
      const nodes = request.variables.key === team.key ? [team] : []
      return jsonResponse({ data: { teams: { nodes, pageInfo } } })
    }
    if (Str.includes("query TeamById")(request.query)) {
      const nodes = request.variables.id === team.id ? [team] : []
      return jsonResponse({ data: { teams: { nodes, pageInfo } } })
    }
    if (Str.includes("query AvailableLabels")(request.query)) {
      return jsonResponse({ data: { issueLabels: { nodes: [bug], pageInfo } } })
    }
    if (Str.includes("mutation UpdateLabel")(request.query)) {
      const input = inputOf(request.variables)
      return jsonResponse({
        data: {
          issueLabelUpdate: {
            success: true,
            issueLabel: {
              id: "label-2",
              name: typeof input.name === "string" ? input.name : bug.name,
              color: typeof input.color === "string" ? input.color : bug.color,
            },
          },
        },
      })
    }
    return jsonResponse({ errors: [{ message: `Unexpected query: ${request.query}` }] }, 400)
  })

const editFailureHandler = () =>
  makeRecorder((request) => {
    if (Str.includes("query TeamByKey")(request.query)) {
      const nodes = request.variables.key === team.key ? [team] : []
      return jsonResponse({ data: { teams: { nodes, pageInfo } } })
    }
    if (Str.includes("query TeamById")(request.query)) {
      const nodes = request.variables.id === team.id ? [team] : []
      return jsonResponse({ data: { teams: { nodes, pageInfo } } })
    }
    if (Str.includes("query AvailableLabels")(request.query)) {
      return jsonResponse({ data: { issueLabels: { nodes: [bug], pageInfo } } })
    }
    if (Str.includes("mutation UpdateLabel")(request.query)) {
      return jsonResponse({ data: { issueLabelUpdate: { success: false, issueLabel: null } } })
    }
    return jsonResponse({ errors: [{ message: `Unexpected query: ${request.query}` }] }, 400)
  })

describe("rata admin label edit", () => {
  test("edits a label by name, ignoring case", async () => {
    const recorder = editHandler()
    const lines: string[] = []
    await runLabel(
      recorder.handler,
      ["edit", "BUG", "--color", "#00ff00", "--format", "json"],
      lines,
    )
    expect(requestOf(recorder, "mutation UpdateLabel")?.variables).toEqual({
      id: "label-2",
      input: { color: "#00ff00" },
    })
    expect(requestOf(recorder, "query AvailableLabels")?.query).toContain("team: { null: true }")
    expect(lastJson(lines)).toEqual({ label: { id: "label-2", name: "bug", color: "#00ff00" } })
  })

  test("maps a failed payload to conflict and the label hint", async () => {
    const recorder = editFailureHandler()
    const lines: string[] = []
    const exit = await runLabel(
      recorder.handler,
      ["edit", "bug", "--color", "#00ff00", "--format", "json"],
      lines,
    )
    expect(lastJson(lines)).toMatchObject({
      error: {
        code: "conflict",
        message: "Linear did not update the label bug.",
        hint: "Check the label name, or pass `--if-not-exists`.",
      },
    })
    expect(exit.code).toBe(4)
  })

  test("edits a label by UUID without a name lookup", async () => {
    const ref = "11111111-2222-3333-4444-555555555555"
    const recorder = editHandler()
    const lines: string[] = []
    await runLabel(recorder.handler, ["edit", ref, "--name", "regression"], lines)
    expect(
      Arr.some(recorder.requests, (request) =>
        Str.includes("query AvailableLabels")(request.query),
      ),
    ).toBe(false)
    expect(requestOf(recorder, "mutation UpdateLabel")?.variables).toEqual({
      id: ref,
      input: { name: "regression" },
    })
    expect(lines).toContain("Updated label regression.")
  })

  test("rejects an unknown team when editing by UUID", async () => {
    const ref = "11111111-2222-3333-4444-555555555555"
    const recorder = editHandler()
    const lines: string[] = []
    const exit = await runLabel(
      recorder.handler,
      ["edit", ref, "--color", "#ffffff", "--team", "NOPE"],
      lines,
    )
    const output = Arr.join(lines, "\n")
    expect(output).toContain("No team with key NOPE")
    expect(output).toContain("A team key and an issue identifier prefix can differ after a rename.")
    expect(output).toContain("`rata admin team list`")
    expect(requestOf(recorder, "mutation UpdateLabel")).toBeUndefined()
    expect(exit.code).toBe(3)
  })

  test("fails when the name does not resolve", async () => {
    const recorder = editHandler()
    const lines: string[] = []
    const exit = await runLabel(recorder.handler, ["edit", "nope", "--color", "#00ff00"], lines)
    expect(Arr.join(lines, "\n")).toContain("No label named nope")
    expect(requestOf(recorder, "mutation UpdateLabel")).toBeUndefined()
    expect(exit.code).toBe(3)
  })

  test("requires --name or --color", async () => {
    const recorder = editHandler()
    const lines: string[] = []
    const exit = await runLabel(recorder.handler, ["edit", "bug"], lines)
    expect(lines).toContain("error: Pass at least one of --name or --color.")
    expect(recorder.requests).toHaveLength(0)
    expect(exit.code).toBe(2)
  })
})
