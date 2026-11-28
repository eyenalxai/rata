import { runRecorded } from "@test/linear/contracts/recorded"
import projectByIdResponse from "@test/linear/contracts/responses/project-by-id.json"
import { describe, expect, test } from "bun:test"

import type { ProjectId } from "@/domain/id"

import { projectId } from "@/domain/id"
import { makeProjectOperations } from "@/linear/operations/project"

const projectUuid = projectId("6f8a1d9c-0b7e-4f2a-9d3c-1e5b7a9c0d21")
const otherProjectUuid = projectId("3c7e5a1b-9d2f-4b8e-a6c4-0f1d2e3a4b5c")

const readProject = (response: unknown, expectedId: ProjectId = projectUuid) =>
  runRecorded({ operation: "ProjectById", variables: { id: expectedId }, response }, (client) =>
    makeProjectOperations(client.execute).byId(projectUuid),
  )

describe("the project by UUID contract", () => {
  test("decodes the recorded response and sends the project UUID", async () => {
    const project = await readProject(projectByIdResponse)

    expect(project?.id).toBe(projectUuid)
    expect(project?.name).toBe("Agent workflow")
    expect(project?.progress).toBe(0.35)
    expect(project?.status.name).toBe("In Progress")
    expect(project?.trashed).toBe(false)
  })

  test("rejects a request that does not carry the project UUID", async () => {
    let failure: unknown = null
    try {
      await readProject(projectByIdResponse, otherProjectUuid)
    } catch (error: unknown) {
      failure = error
    }

    expect(String(failure)).toContain(
      `Expected variable id to be ${JSON.stringify(otherProjectUuid)}, saw ${JSON.stringify(projectUuid)}.`,
    )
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
