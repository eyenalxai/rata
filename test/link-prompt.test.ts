import { makeFakeLinear } from "@test/fake-linear"
import {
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
import { Array as Arr, Option, String as Str } from "effect"

import { teamId } from "@/domain/id"

describe("LinkService.link prompt", () => {
  test("selects a team from the list when --team is absent", async () => {
    const harness = makeHarness(interactive([key("down"), key("enter")]))
    const fake = makeFakeLinear({ teams: [rat, scratch], labels: [] })
    const { result, stored } = await linkTeam(
      fake.handler,
      harness,
      options({ team: Option.none() }),
    )

    expect(result.team).toEqual(scratch)
    expect(stored).toEqual(
      Option.some({ team: "SCR", teamId: teamId("00000000-0000-0000-0000-000000000002") }),
    )
    expect(Arr.some(harness.output, (frame) => Str.includes("RAT  Rata")(frame))).toBe(true)
    expect(Arr.some(harness.output, (frame) => Str.includes("SCR  Scratch")(frame))).toBe(true)
  })

  test("lists a team from the next page", async () => {
    const last = {
      id: teamId("00000000-0000-0000-0000-000000000051"),
      key: "T51",
      name: "Team 51",
      timezone: "America/Los_Angeles",
    }
    const teams = [
      ...Array.from({ length: 50 }, (_, index) => ({
        id: teamId(`00000000-0000-0000-0000-${Str.padStart(12, "0")(String(index + 1))}`),
        key: `T${index + 1}`,
        name: `Team ${index + 1}`,
        timezone: "America/Los_Angeles",
      })),
      last,
    ]
    const moves = Array.from({ length: 50 }, () => key("down"))
    const harness = makeHarness({
      seed: makeLinkSeed({ teams }),
      ...interactive([...moves, key("enter")]),
    })
    const fake = makeFakeLinear({ teams, labels: [] })
    const { result, stored } = await linkTeam(
      fake.handler,
      harness,
      options({ team: Option.none() }),
    )

    expect(result.team).toEqual(last)
    expect(stored).toEqual(
      Option.some({ team: "T51", teamId: teamId("00000000-0000-0000-0000-000000000051") }),
    )
    expect(Arr.some(harness.output, (frame) => Str.includes("T51  Team 51")(frame))).toBe(true)
  })

  test("fails without listing teams when standard input is not a terminal", async () => {
    const harness = makeHarness()
    const fake = makeFakeLinear({ teams: [rat, scratch], labels: [] })
    const { error } = await linkError(fake.handler, harness, options({ team: Option.none() }))
    expect(error._tag).toBe("LinkError")
    if (error._tag === "LinkError") {
      expect(error.message).toContain("--team")
    }
  })
})
