import type { FakeViewer } from "@test/fake-linear/model"
import type { ProfileSeed } from "@test/fixtures/database"

import { makeFakeLinear } from "@test/fake-linear"
import { defaultViewer } from "@test/fake-linear/model"
import {
  authPath,
  interactive,
  linkError,
  linkTeam,
  makeHarness,
  makeLinkSeed,
  options,
  rat,
  scratch,
} from "@test/fixtures/link"
import { key } from "@test/terminal-harness"
import { describe, expect, test } from "bun:test"
import { Array as Arr, Option, Schema, String as Str } from "effect"

import { teamId } from "@/domain/id"
import { Viewer } from "@/linear/decode/viewer"

const bob: FakeViewer = {
  id: "user-2",
  name: "Bob",
  displayName: "bob",
  email: "bob@example.com",
  active: true,
  admin: true,
  organization: { id: "org-2", name: "Globex", urlKey: "globex" },
}

const noEnv = { HOME: "/home/test" }

const twoProfiles: readonly ProfileSeed[] = [
  { name: "default", apiKey: "default-key", isDefault: true },
  { name: "work", apiKey: "work-key" },
]

const twoWorkspaces = () => ({
  "default-key": { viewer: defaultViewer, teams: [rat] },
  "work-key": { viewer: bob, teams: [scratch] },
})

const bobViewer = Option.getOrThrow(Schema.decodeOption(Viewer)(bob))

const workspaceSeed = (overrides: Partial<Parameters<typeof makeLinkSeed>[0]> = {}) =>
  makeLinkSeed({
    teams: [],
    labels: [],
    workspaces: {
      "default-key": { teams: [rat] },
      "work-key": { viewer: bobViewer, teams: [scratch] },
    },
    ...overrides,
  })

describe("LinkService.link workspace", () => {
  test("prompts for the workspace, then lists that workspace's teams", async () => {
    const harness = makeHarness({
      seed: workspaceSeed(),
      env: noEnv,
      profiles: twoProfiles,
      ...interactive([key("down"), key("enter"), key("enter")]),
    })
    const fake = makeFakeLinear({ teams: [rat], labels: [], workspaces: twoWorkspaces() })
    const { result, stored } = await linkTeam(
      fake.handler,
      harness,
      options({ team: Option.none() }),
    )

    expect(result.team).toEqual(scratch)
    expect(stored).toEqual(
      Option.some({
        team: "SCR",
        teamId: teamId("00000000-0000-0000-0000-000000000002"),
        workspace: "work",
      }),
    )
    expect(
      Arr.some(
        harness.output,
        (frame) =>
          Str.includes("* default")(frame) &&
          Str.includes("Ada")(frame) &&
          Str.includes("Acme")(frame),
      ),
    ).toBe(true)
    expect(
      Arr.some(
        harness.output,
        (frame) =>
          Str.includes("work")(frame) &&
          Str.includes("Bob")(frame) &&
          Str.includes("Globex")(frame),
      ),
    ).toBe(true)
    expect(Arr.some(harness.output, (frame) => Str.includes("SCR")(frame))).toBe(true)
    expect(Arr.some(harness.output, (frame) => Str.includes("RAT")(frame))).toBe(false)
  })

  test("resolves --team across the stored workspaces and records the match", async () => {
    const harness = makeHarness({
      seed: workspaceSeed(),
      env: noEnv,
      profiles: twoProfiles,
    })
    const fake = makeFakeLinear({ teams: [rat], labels: [], workspaces: twoWorkspaces() })
    const { result, stored } = await linkTeam(fake.handler, harness, options({}))

    expect(result.team).toEqual(rat)
    expect(stored).toEqual(
      Option.some({
        team: "RAT",
        teamId: teamId("00000000-0000-0000-0000-000000000001"),
        workspace: "default",
      }),
    )
  })

  test("fails when --team exists in several workspaces", async () => {
    const harness = makeHarness({
      seed: workspaceSeed({
        workspaces: {
          "default-key": { teams: [rat] },
          "work-key": { viewer: bobViewer, teams: [rat] },
        },
      }),
      env: noEnv,
      profiles: twoProfiles,
    })
    const fake = makeFakeLinear({
      teams: [rat],
      labels: [],
      workspaces: {
        "default-key": { viewer: defaultViewer, teams: [rat] },
        "work-key": { viewer: bob, teams: [rat] },
      },
    })
    const { error, stored } = await linkError(fake.handler, harness, options({}))

    expect(error._tag).toBe("LinkError")
    if (error._tag === "LinkError") {
      expect(error.message).toContain("default, work")
      expect(error.message).toContain("--workspace")
    }
    expect(Option.isNone(stored)).toBe(true)
  })

  test("creates a missing team in the resolved profile", async () => {
    const harness = makeHarness({
      env: noEnv,
      profiles: twoProfiles,
      config: { workspace: "work" },
    })
    const fake = makeFakeLinear({ teams: [rat], labels: [], workspaces: twoWorkspaces() })
    const { result, stored } = await linkTeam(
      fake.handler,
      harness,
      options({ team: Option.some("LINKZ"), create: true, name: Option.some("Link Test") }),
    )

    expect(result.team.key).toBe("LINKZ")
    expect(stored).toEqual(
      Option.some({
        team: "LINKZ",
        teamId: teamId("00000000-0000-0000-0000-000000000002"),
        workspace: "work",
      }),
    )
    const create = Option.getOrUndefined(
      Arr.findFirst(fake.requests, (request) => Str.includes("mutation TeamCreate")(request.query)),
    )
    expect(create?.authorization).toBe("work-key")
  })

  test("treats profiles with the same key as one workspace", async () => {
    const harness = makeHarness({
      env: noEnv,
      profiles: [
        { name: "default", apiKey: "shared-key", isDefault: true },
        { name: "work", apiKey: "shared-key" },
      ],
    })
    const fake = makeFakeLinear({
      teams: [rat],
      labels: [],
      workspaces: { "shared-key": { viewer: defaultViewer, teams: [rat] } },
    })
    const { result, stored } = await linkTeam(fake.handler, harness, options({}))

    expect(result.team).toEqual(rat)
    expect(stored).toEqual(
      Option.some({
        team: "RAT",
        teamId: teamId("00000000-0000-0000-0000-000000000001"),
        workspace: "default",
      }),
    )
  })

  test("skips the workspace prompt when LINEAR_API_KEY is set", async () => {
    const harness = makeHarness({ profiles: twoProfiles, ...interactive([key("enter")]) })
    const fake = makeFakeLinear({ teams: [rat], labels: [] })
    const { result, stored } = await linkTeam(
      fake.handler,
      harness,
      options({ team: Option.none() }),
    )

    expect(result.team).toEqual(rat)
    expect(stored).toEqual(
      Option.some({ team: "RAT", teamId: teamId("00000000-0000-0000-0000-000000000001") }),
    )
    expect(Arr.some(harness.output, (frame) => Str.includes("Select a workspace")(frame))).toBe(
      false,
    )
    expect(Arr.some(harness.output, (frame) => Str.includes("Select a team")(frame))).toBe(true)
  })

  test("records --workspace in the repository config and uses its key", async () => {
    const harness = makeHarness({ env: noEnv, profiles: twoProfiles })
    const fake = makeFakeLinear({ teams: [rat], labels: [] })
    const { result, stored } = await linkTeam(
      fake.handler,
      harness,
      options({ workspace: Option.some("work") }),
    )

    expect(stored).toEqual(
      Option.some({
        team: "RAT",
        teamId: teamId("00000000-0000-0000-0000-000000000001"),
        workspace: "work",
      }),
    )
    expect(result.workspace).toEqual(Option.some("work"))
  })

  test("fails when --workspace names a missing profile", async () => {
    const harness = makeHarness({ env: noEnv })
    const fake = makeFakeLinear({ teams: [rat], labels: [] })
    const { error, stored } = await linkError(
      fake.handler,
      harness,
      options({ workspace: Option.some("nope") }),
    )

    expect(error._tag).toBe("LinkError")
    if (error._tag === "LinkError") {
      expect(error.message).toContain("nope")
    }
    expect(Option.isNone(stored)).toBe(true)
  })

  test("records --workspace over an existing config", async () => {
    const harness = makeHarness({
      env: noEnv,
      profiles: twoProfiles,
      config: { team: "RAT", workspace: "personal" },
    })
    const fake = makeFakeLinear({ teams: [rat], labels: [] })
    const { result, stored } = await linkTeam(
      fake.handler,
      harness,
      options({ workspace: Option.some("work") }),
    )

    expect(result.workspace).toEqual(Option.some("work"))
    expect(stored).toEqual(
      Option.some({
        team: "RAT",
        teamId: teamId("00000000-0000-0000-0000-000000000001"),
        workspace: "work",
      }),
    )
  })

  test("ignores a corrupt legacy auth file when LINEAR_API_KEY is set", async () => {
    const harness = makeHarness({
      files: new Map([[authPath, "{ not json"]]),
    })
    const fake = makeFakeLinear({ teams: [rat], labels: [] })
    const { result, stored } = await linkTeam(fake.handler, harness, options({}))

    expect(result.team).toEqual(rat)
    expect(stored).toEqual(
      Option.some({ team: "RAT", teamId: teamId("00000000-0000-0000-0000-000000000001") }),
    )
  })

  test("lists a profile with a rejected key in the prompt and links the others", async () => {
    const harness = makeHarness({
      seed: workspaceSeed({ rejectedKeys: ["default-key"] }),
      env: noEnv,
      profiles: twoProfiles,
      ...interactive([key("down"), key("enter"), key("enter")]),
    })
    const fake = makeFakeLinear({
      teams: [rat],
      labels: [],
      workspaces: twoWorkspaces(),
      rejectedKeys: ["default-key"],
    })
    const { result, stored } = await linkTeam(
      fake.handler,
      harness,
      options({ team: Option.none() }),
    )

    expect(result.team).toEqual(scratch)
    expect(stored).toEqual(
      Option.some({
        team: "SCR",
        teamId: teamId("00000000-0000-0000-0000-000000000002"),
        workspace: "work",
      }),
    )
    expect(
      Arr.some(
        harness.output,
        (frame) => Str.includes("default")(frame) && Str.includes("!")(frame),
      ),
    ).toBe(true)
    expect(
      Arr.some(
        harness.output,
        (frame) =>
          Str.includes("work")(frame) &&
          Str.includes("Bob")(frame) &&
          Str.includes("Globex")(frame),
      ),
    ).toBe(true)
  })
})
