import { runRecorded } from "@test/linear/contracts/recorded"
import teamByKeyResponse from "@test/linear/contracts/responses/team-by-key.json"
import { describe, expect, test } from "bun:test"

import { teamId } from "@/domain/id"
import { makeTeamOperations } from "@/linear/operations/team"

const readTeam = () =>
  runRecorded(
    { operation: "TeamByKey", variables: { key: "RAT" }, response: teamByKeyResponse },
    (client) => makeTeamOperations(client.execute).byKey("RAT"),
  )

describe("the team by key contract", () => {
  test("decodes the recorded response", async () => {
    const team = await readTeam()

    expect(team?.id).toBe(teamId("2d4b6f80-1c3a-4e5f-8a7b-9c0d1e2f3a4b"))
    expect(team?.key).toBe("RAT")
    expect(team?.name).toBe("Rata")
    expect(team?.timezone).toBe("America/Los_Angeles")
  })
})
