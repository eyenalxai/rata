import { runRecorded } from "@test/linear/contracts/recorded"
import labelsResponse from "@test/linear/contracts/responses/labels.json"
import { describe, expect, test } from "bun:test"
import { Array as Arr } from "effect"

import { teamId } from "@/domain/id"
import { makeLabelOperations } from "@/linear/operations/label"

const teamUuid = teamId("2d4b6f80-1c3a-4e5f-8a7b-9c0d1e2f3a4b")

const readLabels = () =>
  runRecorded(
    { operation: "Labels", variables: { teamId: teamUuid }, response: labelsResponse },
    (client) => makeLabelOperations(client.execute).list(teamUuid, { after: null, limit: 50 }),
  )

describe("the label list contract", () => {
  test("decodes the recorded response", async () => {
    const labels = await readLabels()

    expect(Arr.map(labels.nodes, (label) => label.name)).toEqual(["ready-for-agent", "bug"])
    expect(labels.nodes[0]?.color).toBe("#5E6AD2")
    expect(labels.pageInfo).toEqual({ hasNextPage: false, endCursor: null })
  })
})
