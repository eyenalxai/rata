import { describe, expect, test } from "bun:test"
import { Option, Schema } from "effect"

import { attachmentId, issueId, labelId, teamId, userId } from "@/domain/id"
import { IssueSummaryNode } from "@/linear/decode/issue"
import { PageInfo } from "@/linear/decode/page"
import { TeamDetail } from "@/linear/decode/team"

const summary = {
  id: issueId("issue-1"),
  identifier: "RAT-1",
  title: "The issue",
  url: "https://linear.app/acme/issue/RAT-1/the-issue",
  state: { name: "In Progress", type: "started" as const },
  priority: 1 as const,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-02T00:00:00.000Z",
  assignee: { id: userId("user-1"), name: "Ada", displayName: "ada" },
  project: null,
  parent: null,
  labels: { nodes: [{ id: labelId("label-1"), name: "ready-for-agent" }] },
}

describe("Linear decoders", () => {
  test("maps the priority value to the domain union", () => {
    const decoded = Option.getOrThrow(Schema.decodeOption(IssueSummaryNode)(summary))

    expect(decoded.priority).toBe("urgent")
  })

  test("rejects an unknown priority and state type", () => {
    expect(Schema.decodeUnknownOption(IssueSummaryNode)({ ...summary, priority: 5 })).toEqual(
      Option.none(),
    )
    expect(
      Schema.decodeUnknownOption(IssueSummaryNode)({
        ...summary,
        state: { name: "Nowhere", type: "unknown" },
      }),
    ).toEqual(Option.none())
  })

  test("decodes a team detail with its label scope and state position", () => {
    const detail = Option.getOrThrow(
      Schema.decodeOption(TeamDetail)({
        id: teamId("00000000-0000-0000-0000-000000000001"),
        key: "RAT",
        name: "Rata",
        timezone: "UTC",
        states: [{ id: "state-1", name: "Todo", type: "unstarted", position: 0 }],
        labels: [{ id: labelId("label-1"), name: "bug", color: "#EB5757", scope: "workspace" }],
        members: [
          {
            id: userId("user-1"),
            name: "Ada",
            displayName: "ada",
            email: "ada@example.com",
          },
        ],
        priorities: [{ priority: 1, label: "Urgent" }],
      }),
    )

    expect(detail.states[0]?.position).toBe(0)
    expect(detail.labels[0]?.scope).toBe("workspace")
  })

  test("decodes a page info cursor", () => {
    expect(
      Option.getOrThrow(
        Schema.decodeOption(PageInfo)({ hasNextPage: true, endCursor: "cursor-1" }),
      ),
    ).toEqual({ hasNextPage: true, endCursor: "cursor-1" })
  })

  test("keeps attachment ids branded", () => {
    const decoded = Option.getOrThrow(
      Schema.decodeOption(
        Schema.Struct({
          attachments: Schema.Array(
            Schema.Struct({
              id: Schema.String.pipe(Schema.brand("AttachmentId")),
            }),
          ),
        }),
      )({ attachments: [{ id: attachmentId("attachment-1") }] }),
    )

    expect(String(decoded.attachments[0]?.id)).toBe("attachment-1")
  })
})
