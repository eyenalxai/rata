import { Console, Effect, Option } from "effect"

import type { TeamNotFoundError, TeamOperations } from "@/api/team"
import type { RepoConfigError, RepoConfigService } from "@/config/repo"
import type { RepoConfig } from "@/config/repo/model"
import type { TeamId } from "@/domain/id"
import type { Team } from "@/linear/decode/team"
import type { LinearApiError } from "@/linear/errors"

import { currentDirectory } from "@/config/repo"
import { isUuid } from "@/domain/id"

type CanonicalTeamLink = {
  readonly kind: "canonical"
  readonly key: string
  readonly id: TeamId
}

type LegacyTeamLink = {
  readonly kind: "legacy"
  readonly stored: string
}

type StoredTeamLink = { readonly kind: "unlinked" } | CanonicalTeamLink | LegacyTeamLink

type CanonicalLookup =
  | { readonly kind: "linked"; readonly team: Team; readonly repair: "none" | "key" | "id" }
  | { readonly kind: "missing" }

type LinkedTeamState =
  | { readonly kind: "unlinked" }
  | { readonly kind: "linked"; readonly team: Team; readonly warning: string | null }
  | { readonly kind: "missing"; readonly stored: string; readonly warning: string }

const reportWarning = (warning: string | null): Effect.Effect<void> =>
  warning === null ? Effect.void : Console.error(`warning: ${warning}`)

const relinkHint =
  "Run `rata admin team list` to see the team keys, then run `rata admin link --team <key>` to repair the link."

const legacyWarning =
  "The stored team link is outdated. Run `rata admin team list` to see the team keys, then run `rata admin link --team <key>` to relink this repository."

const missingWarning = (storedKey: string): string =>
  `The stored team key ${storedKey} no longer exists. ${relinkHint}`

const staleIdWarning = (storedId: string, currentKey: string): string =>
  `The stored team id ${storedId} is stale. Repaired the link to ${currentKey}.`

const staleKeyWarning = (storedKey: string, currentKey: string): string =>
  `The stored team key ${storedKey} is stale. Repaired the link to ${currentKey}.`

const storedTeamLink = (config: RepoConfig | undefined): StoredTeamLink => {
  if (config === undefined) {
    return { kind: "unlinked" }
  }
  const { team, teamId } = config
  if (team === undefined && teamId === undefined) {
    return { kind: "unlinked" }
  }
  if (team !== undefined && teamId !== undefined && !isUuid(team)) {
    return { kind: "canonical", key: team, id: teamId }
  }
  return { kind: "legacy", stored: team ?? teamId ?? "the linked team" }
}

const optionalTeam = (
  lookup: Effect.Effect<Team, TeamNotFoundError | LinearApiError>,
): Effect.Effect<Option.Option<Team>, LinearApiError> =>
  lookup.pipe(
    Effect.asSome,
    Effect.catchTag("TeamNotFoundError", () => Effect.succeedNone),
  )

const lookupCanonicalTeam = (
  link: CanonicalTeamLink,
  teams: TeamOperations,
): Effect.Effect<CanonicalLookup, LinearApiError> =>
  Effect.gen(function* lookupTeamLink() {
    const byId = yield* optionalTeam(teams.byId(link.id))
    if (Option.isSome(byId)) {
      const team = byId.value
      return {
        kind: "linked",
        team,
        repair: link.key === team.key ? "none" : "key",
      } as const
    }
    const byKey = yield* optionalTeam(teams.byKey(link.key))
    if (Option.isSome(byKey)) {
      return { kind: "linked", team: byKey.value, repair: "id" } as const
    }
    return { kind: "missing" } as const
  })

const repairCanonicalLink = Effect.fn("LinkedTeam.repair")(function* repairTeamLink(
  repoConfig: RepoConfigService["Service"],
  config: RepoConfig,
  team: Team,
) {
  const directory = yield* currentDirectory
  yield* repoConfig.patchLink(
    directory,
    { team: team.key, teamId: team.id },
    {
      team: config.team ?? null,
      teamId: config.teamId ?? null,
      workspace: config.workspace ?? null,
    },
  )
})

const warningFor = (
  link: CanonicalTeamLink,
  lookup: Extract<CanonicalLookup, { readonly kind: "linked" }>,
): string | null => {
  if (lookup.repair === "key") {
    return staleKeyWarning(link.key, lookup.team.key)
  }
  if (lookup.repair === "id") {
    return staleIdWarning(link.id, lookup.team.key)
  }
  return null
}

const resolveLinkedTeam = (
  config: RepoConfig | undefined,
  repoConfig: RepoConfigService["Service"],
  teams: TeamOperations,
): Effect.Effect<LinkedTeamState, LinearApiError | RepoConfigError> =>
  Effect.gen(function* resolveTeamLink() {
    if (config === undefined) {
      return { kind: "unlinked" } as const
    }
    const link = storedTeamLink(config)
    if (link.kind === "unlinked") {
      return { kind: "unlinked" } as const
    }
    if (link.kind === "legacy") {
      return { kind: "missing", stored: link.stored, warning: legacyWarning } as const
    }
    const lookup = yield* lookupCanonicalTeam(link, teams)
    if (lookup.kind === "missing") {
      return {
        kind: "missing",
        stored: link.key,
        warning: missingWarning(link.key),
      } as const
    }
    if (lookup.repair !== "none") {
      yield* repairCanonicalLink(repoConfig, config, lookup.team)
    }
    return {
      kind: "linked",
      team: lookup.team,
      warning: warningFor(link, lookup),
    } as const
  })

export { missingWarning, reportWarning, resolveLinkedTeam, storedTeamLink }
