import type { FakeProject, GraphQLRequest } from "@test/fake-linear/model"

import { decodeVariables, jsonResponse, paginate } from "@test/fake-linear/model"
import { Array as Arr, Option, String as Str } from "effect"

import {
  ProjectByIdVariables,
  ProjectCreateVariables,
  ProjectIdVariables,
  ProjectListVariables,
} from "@/linear/variables"

const withTrashed = (project: FakeProject) => ({
  ...project,
  trashed: project.trashed ?? null,
})

const handleProjectMutation = (
  graphql: GraphQLRequest,
  projects: FakeProject[],
): Response | undefined => {
  if (Str.includes("mutation ProjectCreate")(graphql.query)) {
    const { input } = decodeVariables(ProjectCreateVariables, graphql.variables)
    const created: FakeProject = {
      id: `project-${projects.length + 1}`,
      name: input.name,
      progress: 0,
      status: { name: "Backlog" },
    }
    projects.push(created)
    return jsonResponse({
      data: { projectCreate: { success: true, project: withTrashed(created) } },
    })
  }
  if (Str.includes("mutation ProjectDelete")(graphql.query)) {
    const { id } = decodeVariables(ProjectIdVariables, graphql.variables)
    const index = Option.getOrElse(
      Arr.findFirstIndex(projects, (item) => item.id === id),
      () => -1,
    )
    const current = projects[index]
    if (current === undefined) {
      return jsonResponse({ data: { projectDelete: { success: false, entity: null } } })
    }
    const deleted: FakeProject = { ...current, trashed: true }
    projects[index] = deleted
    return jsonResponse({
      data: { projectDelete: { success: true, entity: withTrashed(deleted) } },
    })
  }
  if (Str.includes("mutation ProjectUnarchive")(graphql.query)) {
    const { id } = decodeVariables(ProjectIdVariables, graphql.variables)
    const index = Option.getOrElse(
      Arr.findFirstIndex(projects, (item) => item.id === id),
      () => -1,
    )
    const current = projects[index]
    if (current === undefined) {
      return jsonResponse({ data: { projectUnarchive: { success: false, entity: null } } })
    }
    const restored: FakeProject = { ...current, trashed: false }
    projects[index] = restored
    return jsonResponse({
      data: { projectUnarchive: { success: true, entity: withTrashed(restored) } },
    })
  }
  return undefined
}

const handleProjectQuery = (
  graphql: GraphQLRequest,
  projects: readonly FakeProject[],
): Response | undefined => {
  if (Str.includes("query Projects")(graphql.query)) {
    const variables = decodeVariables(ProjectListVariables, graphql.variables)
    const visible = Arr.map(
      Arr.filter(projects, (project) => variables.includeArchived || project.trashed !== true),
      withTrashed,
    )
    return jsonResponse({ data: { projects: paginate(visible, variables) } })
  }
  if (Str.includes("query ProjectById")(graphql.query)) {
    const variables = decodeVariables(ProjectByIdVariables, graphql.variables)
    const nodes = Arr.map(
      Arr.filter(
        projects,
        (project) =>
          project.id === variables.id && (variables.includeArchived || project.trashed !== true),
      ),
      withTrashed,
    )
    return jsonResponse({ data: { projects: { nodes } } })
  }
  return undefined
}

export { handleProjectMutation, handleProjectQuery }
