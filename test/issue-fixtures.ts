import type { TestAppServices } from "@test/app"
import type { Handler } from "@test/fake-linear/model"
import type { RepositorySeed } from "@test/fixtures/database"
import type { Effect } from "effect"
import type { HttpClientRequest } from "effect/http"

import { runTest } from "@test/app"
import { Array as Arr, Result, Schema, String as Str } from "effect"

import { attachmentId, issueId, labelId, projectId, userId } from "@/domain/id"
import { JsonObject } from "@/domain/json"

const uuid = "5f0c1f2a-3b4c-4d5e-8f90-1234567890ab"

const viewer = {
  id: "u1",
  name: "Ada",
  displayName: "ada",
  email: "ada@example.com",
  active: true,
  admin: false,
  organization: { id: "o1", name: "Rata", urlKey: "rata" },
}

const pageInfo = { hasNextPage: false, endCursor: null }

const state = { name: "In Progress", type: "started" }
const user = { id: userId("u1"), name: "Ada", displayName: "ada" }
const label = { id: labelId("l1"), name: "ready-for-agent" }
const project = { id: projectId("p1"), name: "Tracker" }
const parent = { id: issueId("i0"), identifier: "RAT-0", title: "Map" }

const teams = [
  {
    id: "00000000-0000-0000-0000-000000000001",
    key: "RAT",
    name: "Rata",
    timezone: "America/Los_Angeles",
  },
  {
    id: "00000000-0000-0000-0000-000000000002",
    key: "OPS",
    name: "Operations",
    timezone: "America/New_York",
  },
]

const summaryNode = (identifier: string) => ({
  id: issueId(`id-${identifier}`),
  identifier,
  title: `Title ${identifier}`,
  url: `https://linear.app/eyenalx/issue/${identifier}/title`,
  state,
  priority: 0,
  createdAt: "2026-01-01T08:00:00.000Z",
  updatedAt: "2026-01-01T09:00:00.000Z",
  assignee: user,
  project,
  parent,
  labels: { nodes: [label] },
})

const attachment = {
  id: attachmentId("a1"),
  title: "Design doc",
  subtitle: "Notion",
  url: "https://example.com/doc",
  sourceType: "link",
  createdAt: "2026-01-01T10:00:00.000Z",
}

const RequestBody = Schema.Struct({
  query: Schema.String,
  variables: JsonObject,
})
type RequestBody = typeof RequestBody.Type

const jsonResponse = (body: unknown, status = 200): Response =>
  Response.json(body, {
    status,
    headers: { "content-type": "application/json" },
  })

const readBody = (request: HttpClientRequest.HttpClientRequest): RequestBody => {
  const body = request.body
  if (body._tag !== "Uint8Array" || body.text === undefined) {
    throw new Error("Expected a JSON request body.")
  }
  const decoded = Schema.decodeResult(Schema.fromJsonString(RequestBody))(body.text)
  if (Result.isFailure(decoded)) {
    throw new Error("Expected a JSON request body.")
  }
  return decoded.success
}

const repositorySeed: readonly RepositorySeed[] = [
  { key: process.cwd(), team: "RAT", teamId: "00000000-0000-0000-0000-000000000001" },
]

const withTeamLookup =
  (handler: Handler) =>
  (request: HttpClientRequest.HttpClientRequest): Response => {
    const body = readBody(request)
    if (Str.includes("query Viewer")(body.query)) {
      return jsonResponse({ data: { viewer } })
    }
    if (Str.includes("query TeamByKey")(body.query)) {
      const key = body.variables.key
      const nodes = typeof key === "string" ? Arr.filter(teams, (team) => team.key === key) : []
      return jsonResponse({ data: { teams: { nodes, pageInfo } } })
    }
    if (Str.includes("query TeamById")(body.query)) {
      const id = body.variables.id
      const nodes = typeof id === "string" ? Arr.filter(teams, (team) => team.id === id) : []
      return jsonResponse({ data: { teams: { nodes, pageInfo } } })
    }
    if (Str.includes("query TeamByName")(body.query)) {
      const name = body.variables.name
      const nodes =
        typeof name === "string"
          ? Arr.filter(teams, (team) => Str.toLowerCase(team.name) === Str.toLowerCase(name))
          : []
      return jsonResponse({ data: { teams: { nodes, pageInfo } } })
    }
    if (Str.includes("query TeamStates")(body.query)) {
      return jsonResponse({ data: { team: { states: { nodes: [], pageInfo } } } })
    }
    if (Str.includes("query TeamLabels")(body.query)) {
      return jsonResponse({ data: { issueLabels: { nodes: [], pageInfo } } })
    }
    if (Str.includes("query TeamMembers")(body.query)) {
      return jsonResponse({ data: { team: { members: { nodes: [], pageInfo } } } })
    }
    if (Str.includes("query IssuePriorityValues")(body.query)) {
      return jsonResponse({ data: { issuePriorityValues: [] } })
    }
    return handler(request)
  }

const run = <A, E>(
  handler: Handler,
  effect: Effect.Effect<A, E, TestAppServices>,
  repositories: readonly RepositorySeed[] = repositorySeed,
): Promise<A> => runTest({ http: withTeamLookup(handler), repositories }, effect)

const summaryKeys = [
  "assignee",
  "createdAt",
  "id",
  "identifier",
  "labels",
  "parent",
  "priority",
  "project",
  "state",
  "title",
  "updatedAt",
  "url",
] as const

export {
  attachment,
  jsonResponse,
  pageInfo,
  readBody,
  run,
  type RequestBody,
  summaryKeys,
  summaryNode,
  user,
  uuid,
  viewer,
  withTeamLookup,
}
