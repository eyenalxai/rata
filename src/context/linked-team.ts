import { Effect, Option } from "effect"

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
  readonly warning: string
}

type StoredTeamLink = { readonly kind: "unlinked" } | CanonicalTeamLink | LegacyTeamLink

type LinkedTeamState =
  | { readonly kind: "unlinked" }
  | { readonly kind: "linked"; readonly team: Team; readonly warning: string | null }
  | { readonly kind: "legacy"; readonly stored: string; readonly warning: string }
  | { readonly kind: "missing"; readonly stored: string; readonly warning: string }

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
  return {
    kind: "legacy",
    stored: team ?? teamId ?? "the linked team",
    warning: legacyWarning,
  }
}

const optionalTeam = (
  lookup: Effect.Effect<Team, TeamNotFoundError | LinearApiError>,
): Effect.Effect<Option.Option<Team>, LinearApiError> =>
  lookup.pipe(
    Effect.asSome,
    Effect.catchTag("TeamNotFoundError", () => Effect.succeedNone),
  )

const writeCanonical = Effect.fn("LinkedTeam.writeCanonical")(function* writeCanonicalLink(
  repoConfig: RepoConfigService["Service"],
  config: RepoConfig,
  team: Team,
) {
  const directory = yield* currentDirectory
  yield* repoConfig.write(directory, { ...config, team: team.key, teamId: team.id })
})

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
      return { kind: "legacy", stored: link.stored, warning: link.warning } as const
    }
    const byId = yield* optionalTeam(teams.byId(link.id))
    if (Option.isSome(byId)) {
      const team = byId.value
      if (link.key === team.key) {
        return { kind: "linked", team, warning: null } as const
      }
      yield* writeCanonical(repoConfig, config, team)
      return {
        kind: "linked",
        team,
        warning: staleKeyWarning(link.key, team.key),
      } as const
    }
    const byKey = yield* optionalTeam(teams.byKey(link.key))
    if (Option.isSome(byKey)) {
      const team = byKey.value
      yield* writeCanonical(repoConfig, config, team)
      return {
        kind: "linked",
        team,
        warning: staleIdWarning(link.id, team.key),
      } as const
    }
    return {
      kind: "missing",
      stored: link.key,
      warning: missingWarning(link.key),
    } as const
  })

export {
  type CanonicalTeamLink,
  type LegacyTeamLink,
  legacyWarning,
  type LinkedTeamState,
  missingWarning,
  resolveLinkedTeam,
  staleIdWarning,
  staleKeyWarning,
  type StoredTeamLink,
  storedTeamLink,
}
