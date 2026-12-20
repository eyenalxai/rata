import { Effect } from "effect"

import type { ResolvedContext, ResolvedTeam } from "@/context/model"

import { TeamNotFoundError, TeamResolutionError } from "@/api/team"
import { isUuid } from "@/domain/id"

const missingTeamError = (stored = "the linked team"): TeamNotFoundError =>
  new TeamNotFoundError({
    key: stored,
    message: isUuid(stored) ? `No team with id ${stored}.` : `No team with key ${stored}.`,
  })

const requireTeamError = (
  missing: boolean,
  stored: string | null,
  unlinkedMessage = "No team. Pass --team, or run `rata admin link`.",
): Effect.Effect<never, TeamNotFoundError | TeamResolutionError> => {
  if (missing) {
    return Effect.fail(missingTeamError(stored ?? undefined))
  }
  return Effect.fail(new TeamResolutionError({ message: unlinkedMessage }))
}

const requireTeam = (
  context: ResolvedContext,
  unlinkedMessage?: string,
): Effect.Effect<ResolvedTeam, TeamNotFoundError | TeamResolutionError> =>
  context.team === null
    ? requireTeamError(context.teamMissing, context.storedTeam, unlinkedMessage)
    : Effect.succeed(context.team)

export { missingTeamError, requireTeam, requireTeamError }
