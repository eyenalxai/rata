import type { GraphQLRequest, Handler } from "@test/fake-linear/model"

import { runTest } from "@test/app"
import { lastJson } from "@test/cli-harness"
import { makeFakeLinear } from "@test/fake-linear"
import { runProject, tracker } from "@test/fixtures/project"
import { describe, expect, test } from "bun:test"
import { Array as Arr, Effect, Option, String as Str } from "effect"

import { ProjectService } from "@/api/project"
import { projectId } from "@/domain/id"

const trashed = { ...tracker, trashed: true }

const run = <A, E>(handler: Handler, effect: Effect.Effect<A, E, ProjectService>) =>
  runTest({ http: handler }, effect)

const resolveTrashedProject = (ref: string) =>
  Effect.gen(function* resolveTrashed() {
    const projects = yield* ProjectService
    return yield* projects.resolveTrashed(ref)
  })

const unarchiveMutation = (requests: readonly GraphQLRequest[]): GraphQLRequest | undefined =>
  Option.getOrUndefined(
    Arr.findFirst(requests, (request) => Str.includes("mutation ProjectUnarchive")(request.query)),
  )

describe("ProjectService.resolveTrashed", () => {
  test("reads a trashed project by UUID without listing", async () => {
    const id = "0f8fad5b-d9cb-469f-a165-70867728950e"
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [{ ...trashed, id }] })
    const found = await run(fake.handler, resolveTrashedProject(id))
    expect(found).toEqual({ ...tracker, id: projectId(id), trashed: true })
    const byId = Option.getOrUndefined(
      Arr.findFirst(fake.requests, (request) => Str.includes("query ProjectById")(request.query)),
    )
    expect(byId?.variables).toEqual({ id, includeArchived: true })
    expect(
      Arr.some(fake.requests, (request) => Str.includes("query Projects")(request.query)),
    ).toBe(false)
  })

  test("fails when no project matches the name", async () => {
    const fake = makeFakeLinear({ teams: [], labels: [] })
    const error = await run(fake.handler, resolveTrashedProject("Nope").pipe(Effect.flip))
    expect(error._tag).toBe("ProjectNotFoundError")
    expect(error.message).toContain("project list")
  })

  test("fails when the name matches only a live project", async () => {
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [tracker] })
    const error = await run(fake.handler, resolveTrashedProject("Tracker").pipe(Effect.flip))
    expect(error._tag).toBe("ProjectNotDeletedError")
    expect(error.message).toContain("project delete")
  })

  test("fails when a UUID names a live project", async () => {
    const id = "0f8fad5b-d9cb-469f-a165-70867728950e"
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [{ ...tracker, id }] })
    const error = await run(fake.handler, resolveTrashedProject(id).pipe(Effect.flip))
    expect(error._tag).toBe("ProjectNotDeletedError")
    expect(error.message).toContain("project delete")
  })

  test("fails when several trashed projects share the name", async () => {
    const other = { ...trashed, id: "project-2" }
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [trashed, other] })
    const error = await run(fake.handler, resolveTrashedProject("Tracker").pipe(Effect.flip))
    expect(error._tag).toBe("ProjectNameAmbiguousError")
    expect(error.message).toContain("UUID")
  })

  test("prefers a trashed project over a live one", async () => {
    const other = { ...trashed, id: "project-2" }
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [tracker, other] })
    const found = await run(fake.handler, resolveTrashedProject("tracker"))
    expect(String(found.id)).toBe("project-2")
    expect(found.trashed).toBe(true)
  })

  test("finds a trashed project by name across every page, ignoring case", async () => {
    const decoys = Array.from({ length: 50 }, (_, index) => ({
      id: `project-${index + 1}`,
      name: `Decoy ${index + 1}`,
      progress: 0,
      status: { name: "Backlog" },
    }))
    const fake = makeFakeLinear({
      teams: [],
      labels: [],
      projects: [...decoys, { ...trashed, id: "project-51" }],
    })
    const found = await run(fake.handler, resolveTrashedProject("tracker"))
    expect(String(found.id)).toBe("project-51")
    const pages = Arr.filter(fake.requests, (request) =>
      Str.includes("query Projects")(request.query),
    )
    expect(Arr.map(pages, (request) => request.variables)).toEqual([
      { first: 50, after: null, includeArchived: true },
      { first: 50, after: "project-50", includeArchived: true },
    ])
  })
})

describe("ProjectService.restore", () => {
  test("sends the resolved id and returns the id and name", async () => {
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [trashed] })
    const restored = await run(
      fake.handler,
      Effect.gen(function* restoreProject() {
        const projects = yield* ProjectService
        const project = yield* projects.resolveTrashed("Tracker")
        return yield* projects.restore(project)
      }),
    )
    expect(restored).toEqual({ id: projectId("project-1"), name: "Tracker" })
    expect(unarchiveMutation(fake.requests)?.variables).toEqual({ id: "project-1" })
  })

  test("maps a failed payload to a clear error", async () => {
    const fake = makeFakeLinear({ teams: [], labels: [] })
    const missing = { ...trashed, id: projectId("project-404"), name: "Missing" }
    const error = await run(
      fake.handler,
      Effect.gen(function* restoreProject() {
        const projects = yield* ProjectService
        return yield* projects.restore(missing)
      }).pipe(Effect.flip),
    )
    expect(error._tag).toBe("LinearInternalError")
    expect(error.message).toContain("Missing")
  })
})

describe("project restore", () => {
  test("restores a trashed project by name without a prompt", async () => {
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [trashed] })
    const lines: string[] = []
    await runProject(fake.handler, ["restore", "tracker"], lines)
    expect(lines).toEqual(["Restored Tracker (project-1)."])
    expect(unarchiveMutation(fake.requests)?.variables).toEqual({ id: "project-1" })
  })

  test("restores a trashed project by UUID and prints JSON", async () => {
    const id = "0f8fad5b-d9cb-469f-a165-70867728950e"
    const fake = makeFakeLinear({
      teams: [],
      labels: [],
      projects: [{ ...tracker, id, trashed: true }],
    })
    const lines: string[] = []
    await runProject(fake.handler, ["restore", id, "--format", "json"], lines)
    expect(lastJson(lines)).toEqual({ restored: { id, name: "Tracker" } })
    expect(unarchiveMutation(fake.requests)?.variables).toEqual({ id })
  })

  test("points at project list when no project matches", async () => {
    const fake = makeFakeLinear({ teams: [], labels: [] })
    const lines: string[] = []
    const exit = await runProject(fake.handler, ["restore", "Nope"], lines)
    expect(lines).toEqual([
      "error: No project named Nope. Run `rata admin project list` to see the projects.",
    ])
    expect(exit.code).toBe(3)
    expect(unarchiveMutation(fake.requests)).toBeUndefined()
  })

  test("points at project delete when the project is live", async () => {
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [tracker] })
    const lines: string[] = []
    const exit = await runProject(fake.handler, ["restore", "Tracker"], lines)
    expect(lines).toEqual([
      "error: The project Tracker (project-1) is not in the trash. Run `rata admin project delete` to move it there.",
    ])
    expect(exit.code).toBe(4)
    expect(unarchiveMutation(fake.requests)).toBeUndefined()
  })

  test("asks for the UUID when several trashed projects share the name", async () => {
    const other = { ...trashed, id: "project-2" }
    const fake = makeFakeLinear({ teams: [], labels: [], projects: [trashed, other] })
    const lines: string[] = []
    const exit = await runProject(fake.handler, ["restore", "Tracker"], lines)
    expect(lines).toEqual([
      "error: More than one trashed project is named Tracker. Pass the project UUID instead.",
    ])
    expect(exit.code).toBe(2)
    expect(unarchiveMutation(fake.requests)).toBeUndefined()
  })
})
