import { DateTime, Effect } from "effect"
import { Flag } from "effect/cli"
import { EOL } from "node:os"

import type { KeySource } from "@/config/auth"
import type { DefaultsDocument } from "@/config/defaults"
import type { ContextDocs, TriageMap } from "@/context/docs"
import type { ResolvedContext, ResolvedTeam } from "@/context/model"
import type { TeamLabel, TeamMember, TeamPriority, TeamState } from "@/linear/decode/team"
import type { Viewer } from "@/linear/decode/viewer"

import { warningLine } from "@/cli/output"
import { defineCommand, selectOutput } from "@/cli/spec"
import { statusFullShape, statusShape } from "@/cli/status/shape"
import { CommandSurface } from "@/cli/surface"
import { defaultsDocument, formatDefaults } from "@/config/defaults"
import { readContextDocs } from "@/context/docs"
import { ContextResolver } from "@/context/resolve"
import { trackerCommandWarning } from "@/docs/check"

type StatusViewer = {
  readonly id: string
  readonly name: string
  readonly displayName: string
  readonly email: string
  readonly organization: {
    readonly id: string
    readonly name: string
    readonly urlKey: string
  }
}

type StatusTeam = {
  readonly id: string
  readonly key: string
  readonly name: string
}

type StatusCache = {
  readonly ageSeconds: number
  readonly fetchedAt: string
}

type StatusTeamDetail = {
  readonly timezone: string
  readonly members: readonly TeamMember[]
  readonly priorities: readonly TeamPriority[]
}

type StatusDocument = {
  readonly repository: {
    readonly root: string
    readonly linked: boolean
  }
  readonly workspace: {
    readonly name: string | null
    readonly keySource: KeySource
  }
  readonly viewer: StatusViewer
  readonly team: StatusTeam | null
  readonly project: string | null
  readonly defaults: DefaultsDocument | null
  readonly states: readonly TeamState[]
  readonly labels: readonly TeamLabel[]
  readonly triage: TriageMap | null
  readonly cache: StatusCache | null
  readonly docs: ContextDocs["docs"]
  readonly warning: string | null
  readonly teamDetail?: StatusTeamDetail | null
}

type StatusInput = {
  readonly context: ResolvedContext
  readonly viewer: Viewer
  readonly docs: ContextDocs
  readonly full: boolean
}

const refreshFlag = Flag.Boolean("refresh").pipe(
  Flag.withDescription("Read the team context from Linear and update the cache"),
  Flag.withDefault(false),
)

const fullFlag = Flag.Boolean("full").pipe(
  Flag.withDescription("Include the team timezone, members and priorities"),
  Flag.withDefault(false),
)

const labelWidth = 11

const row = (label: string, value: string): string =>
  `${label}${" ".repeat(labelWidth - label.length)}${value}`

const names = (values: readonly { readonly name: string }[]): string => {
  if (values.length === 0) {
    return "none"
  }
  return values.map((value) => value.name).join(", ")
}

const docStatus = (health: ContextDocs["docs"]["tracker"]): string => {
  if (!health.exists) {
    return "missing"
  }
  return health.healthy === true ? "ok" : "warn"
}

const docsLine = (docs: ContextDocs["docs"]): string =>
  `tracker ${docStatus(docs.tracker)}, triage ${docStatus(docs.triage)}`

const statusWarning = (teamWarning: string | null, docs: ContextDocs["docs"]): string | null => {
  const warnings = [teamWarning, docs.tracker.warning, docs.triage.warning].filter(
    (warning): warning is string => warning !== null,
  )
  return warnings.length === 0 ? null : warnings.join(" ")
}

const teamSummary = (team: ResolvedTeam | null): StatusTeam | null =>
  team === null ? null : { id: team.detail.id, key: team.detail.key, name: team.detail.name }

const statusCache = (team: ResolvedTeam | null): StatusCache | null =>
  team === null
    ? null
    : {
        ageSeconds: team.ageSeconds,
        fetchedAt: DateTime.formatIso(DateTime.makeUnsafe(team.fetchedAt)),
      }

const statusDocument = (input: StatusInput): StatusDocument => {
  const { context, viewer, docs } = input
  const linked = context.storedTeam !== null
  const team = context.team
  const isLinked = linked && team !== null
  const teamDetail =
    input.full && team !== null
      ? {
          timezone: team.detail.timezone,
          members: team.detail.members,
          priorities: team.detail.priorities,
        }
      : undefined
  return {
    repository: { root: context.root, linked },
    workspace: { name: context.profile, keySource: context.keySource },
    viewer: {
      id: viewer.id,
      name: viewer.name,
      displayName: viewer.displayName,
      email: viewer.email,
      organization: viewer.organization,
    },
    team: teamSummary(team),
    project: linked ? context.project : null,
    defaults: isLinked ? defaultsDocument(context.defaults) : null,
    states: context.states,
    labels: context.labels,
    triage: docs.triage,
    cache: statusCache(team),
    docs: docs.docs,
    warning: statusWarning(context.warning, docs.docs),
    ...(input.full ? { teamDetail: teamDetail ?? null } : {}),
  }
}

const apiKeyLine = (keySource: KeySource, profile: string | null): string =>
  keySource === "env" ? "env LINEAR_API_KEY" : `profile ${profile ?? "none"} (${keySource})`

const teamLine = (team: StatusTeam | null, storedTeam: string | undefined): string => {
  if (team !== null) {
    return `${team.key} (${team.name})`
  }
  if (storedTeam === undefined) {
    return "not linked (run rata admin link)"
  }
  return `missing key ${storedTeam} (run rata admin link --team ${storedTeam})`
}

const triageLine = (triage: TriageMap | null): string =>
  triage === null ? "none" : `${Object.keys(triage.roles).length} roles (${triage.source})`

const cacheLine = (cache: StatusCache | null): string =>
  cache === null ? "none" : `${cache.ageSeconds}s old`

const statusText = (document: StatusDocument, storedTeam: string | undefined): string =>
  [
    row("repo:", document.repository.root),
    row("workspace:", document.workspace.name ?? "none"),
    row("api key:", apiKeyLine(document.workspace.keySource, document.workspace.name)),
    row("team:", teamLine(document.team, storedTeam)),
    row("project:", document.project ?? "none"),
    row("defaults:", document.defaults === null ? "none" : formatDefaults(document.defaults)),
    row("states:", names(document.states)),
    row("labels:", names(document.labels)),
    row("triage:", triageLine(document.triage)),
    row("cache:", cacheLine(document.cache)),
    row("docs:", docsLine(document.docs)),
    row("viewer:", `${document.viewer.name} <${document.viewer.email}>`),
    row("org:", `${document.viewer.organization.name} (${document.viewer.organization.urlKey})`),
    ...(document.teamDetail === undefined || document.teamDetail === null
      ? []
      : [
          row("timezone:", document.teamDetail.timezone),
          row("members:", String(document.teamDetail.members.length)),
          row(
            "priorities:",
            document.teamDetail.priorities
              .map((priority) => `${priority.priority}:${priority.label}`)
              .join(", ") || "none",
          ),
        ]),
  ].join(EOL)

const statusSpec = defineCommand("status", {
  summary: "Show the repository, workspace, team context and tracker document health",
  examples: [
    {
      command: "rata status",
      description: "Show the cached context in one call",
    },
    {
      command: "rata status --format json",
      description: "Print the context for an agent",
    },
    {
      command: "rata status --refresh",
      description: "Read the team context from Linear and update the cache",
    },
    {
      command: "rata status --full",
      description: "Add the team timezone, members and priorities",
    },
  ],
  input: { refresh: refreshFlag, full: fullFlag },
  selectable: true,
  outputFor: (input) => selectOutput(input.full ? statusFullShape : statusShape),
  run: (input, control) =>
    Effect.gen(function* status() {
      const resolver = yield* ContextResolver
      const surface = yield* CommandSurface

      const context = yield* resolver.resolve({ refresh: input.refresh })
      const viewer = yield* resolver.viewer(context)
      const docs = yield* readContextDocs(context.root, (content, file) =>
        trackerCommandWarning(content, surface, file),
      )
      const document = statusDocument({
        context,
        viewer,
        docs,
        full: input.full,
      })
      if (control.format === "text" && document.warning !== null) {
        yield* warningLine(document.warning)
      }
      return {
        kind: "resource",
        value: document,
        text: [statusText(document, context.storedTeam ?? undefined)],
      }
    }),
})

export { statusSpec }
