import { runRecorded } from "@test/linear/contracts/recorded"
import projectByIdResponse from "@test/linear/contracts/responses/project-by-id.json"
import { describe, expect, test } from "bun:test"

import { projectId } from "@/domain/id"
import { makeProjectOperations } from "@/linear/operations/project"

const projectUuid = projectId("6f8a1d9c-0b7e-4f2a-9d3c-1e5b7a9c0d21")

const readProject = (response: unknown) =>
  runRecorded({ operation: "ProjectById", response }, (client) =>
    makeProjectOperations(client.execute).byId(projectUuid),
  )

describe("the project by UUID contract", () => {
  test("decodes the recorded response", async () => {
    const project = await readProject(projectByIdResponse)

    expect(project?.id).toBe(projectUuid)
    expect(project?.name).toBe("Agent workflow")
    expect(project?.progress).toBe(0.35)
    expect(project?.status.name).toBe("In Progress")
    expect(project?.trashed).toBe(false)
  })

  test("rejects a pageInfo field the document does not select", async () => {
    const response = {
      data: {
        projects: {
          nodes: projectByIdResponse.data.projects.nodes,
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      },
    }

    let failure: unknown = null
    try {
      await readProject(response)
    } catch (error: unknown) {
      failure = error
    }

    expect(failure).toBeInstanceOf(Error)
    expect(String(failure)).toContain("data.projects.pageInfo is not selected by the document.")
  })
})
