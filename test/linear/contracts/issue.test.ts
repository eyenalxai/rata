import { runRecorded } from "@test/linear/contracts/recorded"
import issueWorkingSetResponse from "@test/linear/contracts/responses/issue-working-set.json"
import { describe, expect, test } from "bun:test"
import { Option, Schema } from "effect"

import { IssueRef } from "@/domain/issue-ref"
import { makeIssueOperations } from "@/linear/operations/issue"

const ref = Option.getOrThrow(Schema.decodeOption(IssueRef)("RAT-174"))

const readWorkingSet = () =>
  runRecorded(
    {
      operation: "IssueWorkingSet",
      variables: { filter: { id: { in: [ref] } } },
      response: issueWorkingSetResponse,
    },
    (client) =>
      makeIssueOperations(client.execute).workingSet([ref], { mode: "working", comments: false }),
  )

describe("the issue working-set contract", () => {
  test("decodes the recorded response with its nested connections", async () => {
    const read = await readWorkingSet()

    expect(read.mode).toBe("working")
    if (read.mode === "working") {
      const node = read.nodes[0]
      expect(node?.identifier).toBe("RAT-174")
      expect(node?.description).toBe("Record the response and decode it.")
      expect(node?.parent?.identifier).toBe("RAT-158")
      expect(node?.labels.nodes[0]?.name).toBe("ready-for-agent")
      expect(node?.inverseRelations.nodes[0]?.issue.identifier).toBe("RAT-176")
      expect(node?.children.nodes[0]?.identifier).toBe("RAT-175")
      expect(node?.parent?.id).not.toBe(node?.children.nodes[0]?.id)
      expect(node?.attachments.nodes[0]?.title).toBe("PR 75")
    }
  })
})
