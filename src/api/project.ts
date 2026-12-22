import { Array as Arr, Context, Effect, Layer, Schema, String as Str } from "effect"

import type { ProjectAlreadyDeletedError, ProjectNotDeletedError } from "@/api/project/errors"
import type { TeamNotFoundError, TeamResolutionError } from "@/api/team"
import type { RepoConfigError } from "@/config/repo"
import type { ProjectId } from "@/domain/id"
import type { Connection } from "@/linear/connection"
import type { Project, ProjectCreateOptions, ProjectIdentity } from "@/linear/decode/project"
import type { LinearApiError } from "@/linear/errors"
import type { ProjectCreateInput } from "@/linear/input"
import type { ProjectListOptions } from "@/linear/operations/project"
import type { ProjectCreateVariables, ProjectIdVariables } from "@/linear/variables"

import {
  alreadyDeletedError,
  notDeletedError,
  ProjectNameAmbiguousError,
  ProjectNotFoundError,
} from "@/api/project/errors"
import {
  projectCreateMutation,
  projectDeleteMutation,
  projectUnarchiveMutation,
} from "@/api/project/query"
import { reportWarning } from "@/context/linked-team"
import { ContextResolver } from "@/context/resolve"
import { isUuid, projectId } from "@/domain/id"
import { collectConnection, pageSize } from "@/linear/connection"
import { ProjectArchivePayload, ProjectCreatePayload } from "@/linear/decode/project"
import { LinearGateway } from "@/linear/gateway"
import { makeGatewayMutationRunner, mutationValue } from "@/linear/mutation"

type ProjectResolveError =
  | LinearApiError
  | ProjectNotFoundError
  | ProjectAlreadyDeletedError
  | ProjectNameAmbiguousError

type ProjectServiceShape = {
  readonly list: (options: ProjectListOptions) => Effect.Effect<Connection<Project>, LinearApiError>
  readonly resolve: (ref: string) => Effect.Effect<Project, ProjectResolveError>
  readonly resolveId: (ref: string) => Effect.Effect<ProjectId, ProjectResolveError>
  readonly resolveTrashed: (
    ref: string,
  ) => Effect.Effect<
    Project,
    LinearApiError | ProjectNotFoundError | ProjectNotDeletedError | ProjectNameAmbiguousError
  >
  readonly delete: (project: Project) => Effect.Effect<ProjectIdentity, LinearApiError>
  readonly restore: (project: Project) => Effect.Effect<ProjectIdentity, LinearApiError>
  readonly create: (
    options: ProjectCreateOptions,
  ) => Effect.Effect<
    Project,
    LinearApiError | RepoConfigError | TeamNotFoundError | TeamResolutionError
  >
}

class ProjectService extends Context.Service<ProjectService, ProjectServiceShape>()(
  "rata-cli/api/project/ProjectService",
) {}

const layer = Layer.effect(
  ProjectService,
  Effect.gen(function* projectServiceLayer() {
    const gateway = yield* LinearGateway
    const contexts = yield* ContextResolver
    const mutations = makeGatewayMutationRunner(gateway)

    const list = Effect.fn("ProjectService.list")(function* listProjects(
      options: ProjectListOptions,
    ) {
      return yield* gateway.project.list(options)
    })

    const projectById = Effect.fn("ProjectService.projectById")(function* projectById(
      id: ProjectId,
    ) {
      return yield* gateway.project.byId(id)
    })

    const allByName = Effect.fn("ProjectService.allByName")(function* allByName(name: string) {
      const all = yield* collectConnection((after) =>
        list({ after, limit: pageSize, includeArchived: true }),
      )
      return Arr.filter(all, (project) => Str.toLowerCase(project.name) === Str.toLowerCase(name))
    })

    const resolveProject = Effect.fn("ProjectService.resolveProject")(function* resolveProject<E>(
      ref: string,
      state: "live" | "trashed",
      wrongState: (project: Project) => E,
    ): Effect.fn.Return<
      Project,
      LinearApiError | ProjectNotFoundError | ProjectNameAmbiguousError | E
    > {
      const wantTrashed = state === "trashed"
      if (isUuid(ref)) {
        const project = yield* projectById(projectId(ref))
        if (project === undefined) {
          return yield* new ProjectNotFoundError({
            ref,
            message: `No project with id ${ref}. Run \`rata admin project list\` to see the projects.`,
          })
        }
        if (project.trashed !== wantTrashed) {
          return yield* Effect.fail(wrongState(project))
        }
        return project
      }
      const matches = yield* allByName(ref)
      const wanted = Arr.filter(matches, (project) => project.trashed === wantTrashed)
      if (wanted.length > 1) {
        return yield* new ProjectNameAmbiguousError({
          projectName: ref,
          message: `More than one ${state} project is named ${ref}. Pass the project UUID instead.`,
        })
      }
      const match = wanted[0]
      if (match === undefined) {
        const other = matches[0]
        if (other !== undefined) {
          return yield* Effect.fail(wrongState(other))
        }
        return yield* new ProjectNotFoundError({
          ref,
          message: `No project named ${ref}. Run \`rata admin project list\` to see the projects.`,
        })
      }
      return match
    })

    const resolve = Effect.fn("ProjectService.resolve")(function* resolveLive(ref: string) {
      return yield* resolveProject(ref, "live", alreadyDeletedError)
    })

    const resolveId = Effect.fn("ProjectService.resolveId")(function* resolveLiveId(ref: string) {
      const project = yield* resolve(ref)
      return project.id
    })

    const resolveTrashed = Effect.fn("ProjectService.resolveTrashed")(
      function* resolveTrashedProject(ref: string) {
        return yield* resolveProject(ref, "trashed", notDeletedError)
      },
    )

    const deleteProject = Effect.fn("ProjectService.delete")(function* deleteProject(
      project: Project,
    ) {
      const deleted = yield* mutations.run({
        document: projectDeleteMutation,
        variables: { id: project.id } satisfies ProjectIdVariables,
        response: Schema.Struct({ projectDelete: ProjectArchivePayload }),
        select: (payload) =>
          mutationValue(payload.projectDelete.success, payload.projectDelete.entity),
        message: `Linear did not delete the project ${project.name}.`,
      })
      return { id: deleted.id, name: deleted.name }
    })

    const restoreProject = Effect.fn("ProjectService.restore")(function* restoreProject(
      project: Project,
    ) {
      const restored = yield* mutations.run({
        document: projectUnarchiveMutation,
        variables: { id: project.id } satisfies ProjectIdVariables,
        response: Schema.Struct({ projectUnarchive: ProjectArchivePayload }),
        select: (payload) =>
          mutationValue(payload.projectUnarchive.success, payload.projectUnarchive.entity),
        message: `Linear did not restore the project ${project.name}.`,
      })
      return { id: restored.id, name: restored.name }
    })

    const create = Effect.fn("ProjectService.create")(function* createProject(
      options: ProjectCreateOptions,
    ) {
      const requested = options.teams !== undefined && options.teams.length > 0 ? options.teams : []
      const teamIds =
        requested.length > 0
          ? yield* Effect.forEach(
              requested,
              (team) =>
                contexts.resolveTeam({ team }).pipe(Effect.map((resolved) => resolved.team.id)),
              { concurrency: 1 },
            )
          : yield* contexts.resolveTeam().pipe(
              Effect.tap((resolved) => reportWarning(resolved.warning)),
              Effect.map((resolved) => [resolved.team.id]),
            )
      const input: ProjectCreateInput = {
        name: options.name,
        teamIds,
        ...(options.description === undefined ? null : { description: options.description }),
      }
      return yield* mutations.run({
        document: projectCreateMutation,
        variables: { input } satisfies ProjectCreateVariables,
        response: Schema.Struct({ projectCreate: ProjectCreatePayload }),
        select: (payload) =>
          mutationValue(payload.projectCreate.success, payload.projectCreate.project),
        message: `Linear did not create the project ${options.name}.`,
      })
    })

    return ProjectService.of({
      create,
      delete: deleteProject,
      list,
      resolve,
      resolveId,
      resolveTrashed,
      restore: restoreProject,
    })
  }),
)

export { layer, ProjectService }
