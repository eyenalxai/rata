import type { MemorySeed, MemoryTeam } from "@test/fake-linear/gateway/model"

import { runTest } from "@test/app"
import { lastJson, runRootMemory } from "@test/cli-harness"
import { makeMemoryGateway } from "@test/fake-linear/gateway/memory"
import { defaultEnv, defaultViewer } from "@test/fake-linear/model"
import { describe, expect, test } from "bun:test"
import { Array as Arr, Effect, Option, Schema } from "effect"

import { TeamService } from "@/api/team"
import { labelId, teamId, userId, workflowStateId } from "@/domain/id"
import { JsonObject } from "@/domain/json"
import { Viewer } from "@/linear/decode/viewer"

const viewer = Option.getOrThrow(Schema.decodeOption(Viewer)(defaultViewer))

const states = Array.from({ length: 60 }, (_, index) => ({
  id: workflowStateId(`state-${index}`),
  name: `State ${index}`,
  type: index % 2 === 0 ? ("unstarted" as const) : ("started" as const),
  position: 100 - index,
}))

const members = [
  ...Array.from({ length: 60 }, (_, index) => ({
    id: userId(`member-${index}`),
    name: `Member ${index}`,
    displayName: `member${index}`,
    email: `member${index}@example.com`,
    active: true,
  })),
  {
    id: userId("member-disabled"),
    name: "Disabled",
    displayName: "disabled",
    email: "disabled@example.com",
    active: false,
  },
]

const labels = [
  ...Array.from({ length: 60 }, (_, index) => ({
    id: labelId(`label-${index}`),
    name: `Label ${index}`,
    color: "#5E6AD2",
    teamId: teamId("00000000-0000-0000-0000-000000000001"),
  })),
  {
    id: labelId("label-workspace"),
    name: "Workspace",
    color: "#EB5757",
    teamId: null,
  },
]

const team: MemoryTeam = {
  id: teamId("00000000-0000-0000-0000-000000000001"),
  key: "RAT",
  name: "Rata",
  timezone: "America/Los_Angeles",
  states,
  members,
  priorities: [
    { priority: 3, label: "Medium" },
    { priority: 0, label: "No priority" },
  ],
}

const seed: MemorySeed = { viewer, teams: [team], labels }

const TeamDocument = Schema.Struct({
  key: Schema.String,
  states: Schema.Array(JsonObject),
  labels: Schema.Array(JsonObject),
  members: Schema.Array(JsonObject),
  priorities: Schema.Array(JsonObject),
})

const ErrorEnvelope = Schema.Struct({
  error: Schema.Struct({
    code: Schema.String,
    message: Schema.String,
    hint: Schema.NullOr(Schema.String),
  }),
})

const showTeam = () =>
  runTest(
    { env: defaultEnv, gateway: makeMemoryGateway(seed) },
    Effect.gen(function* show() {
      const teams = yield* TeamService
      return yield* teams.details("RAT")
    }),
  )

describe("TeamService.details", () => {
  test("returns every state, label and member, with priorities sorted", async () => {
    const detail = await showTeam()

    expect(detail.states).toHaveLength(60)
    expect(detail.states[0]?.position).toBe(41)
    expect(detail.states.at(-1)?.position).toBe(100)
    expect(detail.labels).toHaveLength(61)
    expect(
      Option.getOrUndefined(
        Arr.findFirst(detail.labels, (label) => label.id === labelId("label-workspace")),
      )?.scope,
    ).toBe("workspace")
    expect(
      Option.getOrUndefined(
        Arr.findFirst(detail.labels, (label) => label.id === labelId("label-0")),
      )?.scope,
    ).toBe("team")
    expect(detail.members).toHaveLength(60)
    expect(Arr.some(detail.members, (member) => member.id === userId("member-disabled"))).toBe(
      false,
    )
    expect(Arr.map(detail.priorities, (priority) => priority.priority)).toEqual([0, 3])
  })
})

describe("team show", () => {
  test("uses the linked team and prints the complete read model", async () => {
    const lines: string[] = []
    await runRootMemory(seed, ["admin", "team", "show", "--format", "json"], lines, [
      { key: process.cwd(), team: "RAT", teamId: team.id },
    ])

    const document = Option.getOrThrow(Schema.decodeUnknownOption(TeamDocument)(lastJson(lines)))
    expect(document.key).toBe("RAT")
    expect(document.states).toHaveLength(60)
    expect(document.labels).toHaveLength(61)
    expect(document.members).toHaveLength(60)
    expect(document.priorities).toHaveLength(2)
  })

  test("repairs a canonical stale link and warns", async () => {
    const lines: string[] = []
    const errors: string[] = []
    await runRootMemory(
      seed,
      ["admin", "team", "show", "--format", "json"],
      lines,
      [{ key: process.cwd(), team: "OLD", teamId: team.id }],
      { errors },
    )

    const document = Option.getOrThrow(Schema.decodeUnknownOption(TeamDocument)(lastJson(lines)))
    expect(document.key).toBe("RAT")
    expect(errors).toEqual(["warning: The stored team key OLD is stale. Repaired the link to RAT."])
  })

  test("fails not_found for a missing UUID reference", async () => {
    const missingId = "11111111-1111-1111-1111-111111111111"
    const lines: string[] = []
    const exit = await runRootMemory(
      seed,
      ["admin", "team", "show", missingId, "--format", "json"],
      lines,
      [],
    )

    const error = Option.getOrThrow(Schema.decodeUnknownOption(ErrorEnvelope)(lastJson(lines)))
    expect(exit.code).toBe(3)
    expect(error.error.code).toBe("not_found")
    expect(error.error.message).toBe(`No team with id ${missingId}.`)
  })

  test("fails with not_linked without a reference or a link", async () => {
    const lines: string[] = []
    const exit = await runRootMemory(seed, ["admin", "team", "show", "--format", "json"], lines, [])

    const error = Option.getOrThrow(Schema.decodeUnknownOption(ErrorEnvelope)(lastJson(lines)))
    expect(error.error.code).toBe("not_linked")
    expect(error.error.message).toBe(
      "No team is linked. Pass a team key or id, or run `rata admin link`.",
    )
    expect(exit.code).toBe(2)
  })
})
