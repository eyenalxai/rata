import { Schema } from "effect"

import type { Project } from "@/linear/decode/project"

import { ProjectId } from "@/domain/id"

class ProjectNotFoundError extends Schema.TaggedError<
  ProjectNotFoundError,
  { readonly brand: unique symbol }
>()("ProjectNotFoundError", {
  code: Schema.tag("not_found"),
  ref: Schema.String,
  message: Schema.String,
}) {}

class ProjectAlreadyDeletedError extends Schema.TaggedError<
  ProjectAlreadyDeletedError,
  { readonly brand: unique symbol }
>()("ProjectAlreadyDeletedError", {
  code: Schema.tag("conflict"),
  projectName: Schema.String,
  id: ProjectId,
  message: Schema.String,
}) {}

class ProjectNameAmbiguousError extends Schema.TaggedError<
  ProjectNameAmbiguousError,
  { readonly brand: unique symbol }
>()("ProjectNameAmbiguousError", {
  code: Schema.tag("ambiguous"),
  projectName: Schema.String,
  message: Schema.String,
}) {}

class ProjectNotDeletedError extends Schema.TaggedError<
  ProjectNotDeletedError,
  { readonly brand: unique symbol }
>()("ProjectNotDeletedError", {
  code: Schema.tag("conflict"),
  projectName: Schema.String,
  id: ProjectId,
  message: Schema.String,
}) {}

const alreadyDeletedError = (project: Project): ProjectAlreadyDeletedError =>
  new ProjectAlreadyDeletedError({
    projectName: project.name,
    id: project.id,
    message: `The project ${project.name} (${project.id}) is in the trash. Run \`rata admin project restore\` to bring it back.`,
  })

const notDeletedError = (project: Project): ProjectNotDeletedError =>
  new ProjectNotDeletedError({
    projectName: project.name,
    id: project.id,
    message: `The project ${project.name} (${project.id}) is not in the trash. Run \`rata admin project delete\` to move it there.`,
  })

export {
  alreadyDeletedError,
  notDeletedError,
  ProjectAlreadyDeletedError,
  ProjectNameAmbiguousError,
  ProjectNotFoundError,
  ProjectNotDeletedError,
}
