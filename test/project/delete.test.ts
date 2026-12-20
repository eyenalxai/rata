import type { GraphQLRequest } from "@test/fake-linear/model"

import { lastJson } from "@test/cli-harness"
import { makeFakeLinear } from "@test/fake-linear"
import { runProject, tracker } from "@test/fixtures/project"
import { typed } from "@test/terminal-harness"
import { describe, expect, test } from "bun:test"
import { Array as Arr, Option, String as Str } from "effect"

const deleteMutation = (requests: readonly GraphQLRequest[]): GraphQLRequest | undefined =>
  Option.getOrUndefined(
    Arr.findFirst(requests, (request) => Str.includes("mutation ProjectDelete")(request.query)),
  )

describe("project delete", () => {
  test("prompts with the project name and deletes on yes", async () => {
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [tracker] })
    const lines: string[] = []
    await runProject(fake.handler, ["delete", "tracker"], lines, [typed("y")])
    expect(lines).toEqual(["Deleted Tracker (project-1)."])
    expect(deleteMutation(fake.requests)?.variables).toEqual({ id: "project-1" })
  })

  test("deletes a project by UUID", async () => {
    const id = "0f8fad5b-d9cb-469f-a165-70867728950e"
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [{ ...tracker, id }] })
    const lines: string[] = []
    await runProject(fake.handler, ["delete", id], lines, [typed("y")])
    expect(lines).toEqual([`Deleted Tracker (${id}).`])
    expect(deleteMutation(fake.requests)?.variables).toEqual({ id })
  })

  test("aborts without a mutation when the answer is not yes", async () => {
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [tracker] })
    const lines: string[] = []
    await runProject(fake.handler, ["delete", "Tracker"], lines, [typed("no")])
    expect(lines).toEqual(["Aborted."])
    expect(deleteMutation(fake.requests)).toBeUndefined()
  })

  test("keeps the Aborted line when JSON is selected", async () => {
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [tracker] })
    const lines: string[] = []
    await runProject(fake.handler, ["delete", "Tracker", "--format", "json"], lines, [typed("no")])
    expect(lines).toEqual(["Aborted."])
    expect(deleteMutation(fake.requests)).toBeUndefined()
  })

  test("fails without a TTY and points at --yes", async () => {
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [tracker] })
    const lines: string[] = []
    const exit = await runProject(
      fake.handler,
      ["delete", "Tracker", "--format", "json"],
      lines,
      [],
      false,
    )
    expect(exit.code).toBe(2)
    expect(JSON.parse(lines.at(-1) ?? "")).toMatchObject({
      error: { code: "validation", hint: "Pass --yes to skip the prompt." },
    })
    expect(deleteMutation(fake.requests)).toBeUndefined()
  })

  test("skips the prompt with --yes and prints JSON", async () => {
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [tracker] })
    const lines: string[] = []
    await runProject(fake.handler, ["delete", "Tracker", "--yes", "--format", "json"], lines)
    expect(lines).toHaveLength(1)
    expect(lastJson(lines)).toEqual({ deleted: { id: "project-1", name: "Tracker" } })
    expect(deleteMutation(fake.requests)?.variables).toEqual({ id: "project-1" })
  })

  test("points at project list when no project matches", async () => {
    const fake = makeFakeLinear({ teams: [], labels: [] })
    const lines: string[] = []
    const exit = await runProject(fake.handler, ["delete", "Nope", "--yes"], lines)
    expect(lines).toEqual([
      "error: No project named Nope. Run `rata admin project list` to see the projects.",
    ])
    expect(exit.code).toBe(3)
    expect(deleteMutation(fake.requests)).toBeUndefined()
  })

  test("points at project restore when the project is in the trash", async () => {
    const trashed = { ...tracker, trashed: true }
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [trashed] })
    const lines: string[] = []
    const exit = await runProject(fake.handler, ["delete", "Tracker", "--yes"], lines)
    expect(lines).toEqual([
      "error: The project Tracker (project-1) is in the trash. Run `rata admin project restore` to bring it back.",
    ])
    expect(exit.code).toBe(4)
    expect(deleteMutation(fake.requests)).toBeUndefined()
  })

  test("asks for the UUID when several live projects share the name", async () => {
    const other = { ...tracker, id: "project-2" }
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [tracker, other] })
    const lines: string[] = []
    const exit = await runProject(fake.handler, ["delete", "Tracker", "--yes"], lines)
    expect(lines).toEqual([
      "error: More than one live project is named Tracker. Pass the project UUID instead.",
    ])
    expect(exit.code).toBe(2)
    expect(deleteMutation(fake.requests)).toBeUndefined()
  })
})
