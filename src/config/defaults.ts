import { Array as Arr, Context, Effect, Layer, Option, Schema } from "effect"

import type { LabelNotFoundError } from "@/api/label"
import type { TeamNotFoundError } from "@/api/team"
import type { DefaultsPatch, RepoConfigError } from "@/config/repo"
import type { RepoConfig } from "@/config/repo/model"
import type { ContextResolveError } from "@/context/resolve/model"
import type { TeamId } from "@/domain/id"
import type { IssueDefaults } from "@/domain/issue-defaults"
import type { Priority } from "@/domain/priority"
import type { LinearApiError } from "@/linear/errors"
import type { AssigneeError } from "@/tracker/assignee"
import type { AssigneeInputError } from "@/tracker/error"

import { LabelService } from "@/api/label"
import { TeamResolutionError } from "@/api/team"
import { currentDirectory, RepoConfigService } from "@/config/repo"
import { linkExpectationOf } from "@/config/repo/model"
import { reportWarning } from "@/context/linked-team"
import { ContextResolver } from "@/context/resolve"
import { issueDefaults } from "@/domain/issue-defaults"
import { PrioritySchema } from "@/domain/priority"
import { LinearGateway } from "@/linear/gateway"
import { resolveAssignee, validateAssignee } from "@/tracker/assignee"

const DefaultsDocument = Schema.Struct({
  assignee: Schema.NullOr(Schema.String),
  labels: Schema.Array(Schema.String),
  priority: Schema.NullOr(PrioritySchema),
})

type DefaultsDocument = typeof DefaultsDocument.Type

const defaultsDocument = (defaults: IssueDefaults): DefaultsDocument => ({
  assignee: defaults.assignee,
  labels: defaults.labels,
  priority: defaults.priority,
})

const formatDefaults = (document: DefaultsDocument): string => {
  const parts: string[] = []
  if (document.assignee !== null) {
    parts.push(`assignee ${document.assignee}`)
  }
  if (document.labels.length > 0) {
    parts.push(`labels ${Arr.join(document.labels, ", ")}`)
  }
  if (document.priority !== null) {
    parts.push(`priority ${document.priority}`)
  }
  return parts.length === 0 ? "none" : Arr.join(parts, ", ")
}

type SetDefaultsOptions = {
  readonly assignee?: string | undefined
  readonly labels?: readonly string[] | undefined
  readonly priority?: Priority | undefined
  readonly dryRun?: boolean | undefined
}

type UnsetDefaultsOptions = {
  readonly assignee: boolean
  readonly labels: boolean
  readonly priority: boolean
  readonly dryRun?: boolean | undefined
}

type IssueDefaultsError =
  | AssigneeError
  | ContextResolveError
  | LabelNotFoundError
  | LinearApiError
  | RepoConfigError
  | TeamNotFoundError
  | TeamResolutionError

type IssueDefaultsServiceShape = {
  readonly show: Effect.Effect<IssueDefaults, RepoConfigError | AssigneeInputError>
  readonly set: (options: SetDefaultsOptions) => Effect.Effect<IssueDefaults, IssueDefaultsError>
  readonly unset: (
    options: UnsetDefaultsOptions,
  ) => Effect.Effect<IssueDefaults, IssueDefaultsError>
}

const applyDefaultsPatch = (current: IssueDefaults, patch: DefaultsPatch): IssueDefaults => ({
  assignee: patch.defaultAssignee === undefined ? current.assignee : patch.defaultAssignee,
  labels: patch.defaultLabels === undefined ? current.labels : (patch.defaultLabels ?? []),
  priority: patch.defaultPriority === undefined ? current.priority : patch.defaultPriority,
})

class IssueDefaultsService extends Context.Service<
  IssueDefaultsService,
  IssueDefaultsServiceShape
>()("rata-cli/config/defaults/IssueDefaultsService") {}

const layer = Layer.effect(
  IssueDefaultsService,
  Effect.gen(function* issueDefaultsLayer() {
    const repoConfig = yield* RepoConfigService
    const labels = yield* LabelService
    const contexts = yield* ContextResolver
    const gateway = yield* LinearGateway
    const viewer = contexts
      .resolve({ withTeam: false })
      .pipe(Effect.flatMap((context) => contexts.viewer(context)))

    const validateStoredAssignee = Effect.fn("IssueDefaults.validateStoredAssignee")(
      function* validateStoredAssigneeValue(assignee: string | null) {
        if (assignee !== null) {
          yield* validateAssignee(assignee)
        }
      },
    )

    const readConfig = Effect.fn("IssueDefaults.readConfig")(function* readStoredConfig() {
      const directory = yield* currentDirectory
      const storedConfig = yield* repoConfig.read(directory)
      return Option.getOrUndefined(storedConfig)
    })

    const show = Effect.gen(function* showDefaults() {
      const config = yield* readConfig()
      const defaults = issueDefaults(config)
      yield* validateStoredAssignee(defaults.assignee)
      return defaults
    }).pipe(Effect.withSpan("IssueDefaults.show"))

    const requireLinkedConfig = Effect.fn("IssueDefaults.requireLinked")(function* linked() {
      const unlinkedMessage = "No repository link. Run `rata admin link --team <key>` first."
      const stored = yield* readConfig()
      if (stored === undefined) {
        return yield* new TeamResolutionError({ message: unlinkedMessage })
      }
      const resolved = yield* contexts.resolveTeam({ unlinkedMessage })
      yield* reportWarning(resolved.warning)
      const config: RepoConfig = { ...stored, team: resolved.team.key, teamId: resolved.team.id }
      return { config, teamId: resolved.team.id }
    })

    const resolveLabels = Effect.fn("IssueDefaults.resolveLabels")(function* resolveLabelNames(
      teamId: TeamId,
      names: readonly string[],
    ) {
      const resolved: string[] = []
      const seen = new Set<string>()
      for (const name of names) {
        const label = yield* labels.byName(teamId, name)
        if (!seen.has(label.id)) {
          seen.add(label.id)
          resolved.push(label.name)
        }
      }
      return resolved
    })

    const set = Effect.fn("IssueDefaults.set")(function* setDefaults(options: SetDefaultsOptions) {
      const resolvedAssignee =
        options.assignee === undefined
          ? undefined
          : (yield* resolveAssignee(gateway, viewer, options.assignee)).value
      if (options.assignee === undefined) {
        const storedConfig = yield* readConfig()
        const stored = issueDefaults(storedConfig)
        yield* validateStoredAssignee(stored.assignee)
      }
      const { config, teamId } = yield* requireLinkedConfig()
      const priority =
        options.priority === undefined
          ? undefined
          : options.priority === "none"
            ? null
            : options.priority
      const basePatch: DefaultsPatch = {
        ...(resolvedAssignee === undefined ? null : { defaultAssignee: resolvedAssignee }),
        ...(priority === undefined ? null : { defaultPriority: priority }),
      }
      let patch = basePatch
      if (options.labels !== undefined) {
        const resolvedLabels = yield* resolveLabels(teamId, options.labels)
        patch = { ...basePatch, defaultLabels: resolvedLabels }
      }
      if (options.dryRun === true) {
        return applyDefaultsPatch(issueDefaults(config), patch)
      }
      const directory = yield* currentDirectory
      const storedEffect =
        options.labels === undefined
          ? repoConfig.patchDefaults(directory, patch)
          : repoConfig.patchLinkedDefaults(directory, patch, linkExpectationOf(config))
      const stored = yield* storedEffect
      return issueDefaults(stored)
    })

    const unset = Effect.fn("IssueDefaults.unset")(function* unsetDefaults(
      options: UnsetDefaultsOptions,
    ) {
      const config = yield* readConfig()
      const current = issueDefaults(config)
      if (!options.assignee) {
        yield* validateStoredAssignee(current.assignee)
      }
      const patch: DefaultsPatch = {
        ...(options.assignee ? { defaultAssignee: null } : null),
        ...(options.labels ? { defaultLabels: null } : null),
        ...(options.priority ? { defaultPriority: null } : null),
      }
      const next = applyDefaultsPatch(current, patch)
      if (options.dryRun === true || config === undefined) {
        return next
      }
      const directory = yield* currentDirectory
      const stored = yield* repoConfig.patchDefaults(directory, patch)
      return issueDefaults(stored)
    })

    return IssueDefaultsService.of({ set, show, unset })
  }),
)

export {
  type DefaultsDocument,
  defaultsDocument,
  formatDefaults,
  type IssueDefaultsError,
  IssueDefaultsService,
  layer,
}
