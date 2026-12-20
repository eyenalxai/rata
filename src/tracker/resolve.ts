import { Effect, String as Str } from "effect"

import type {
  ContextLabelNotFoundError,
  ContextStateNotFoundError,
  ResolvedContext,
} from "@/context/model"
import type { ContextResolver } from "@/context/resolve"
import type { ContextResolveError } from "@/context/resolve/model"
import type { IssueId, TeamId, UserId } from "@/domain/id"
import type { InvalidIssueRef, IssueRef } from "@/domain/issue-ref"
import type { TeamLabel, TeamState } from "@/linear/decode/team"
import type { LinearApiError } from "@/linear/errors"
import type { LinearGatewayShape } from "@/linear/gateway"

import { requireTeam } from "@/context/team-error"
import { isUuid, issueId, userId } from "@/domain/id"
import { parseRefOrFail } from "@/domain/issue-ref"
import { AssigneeInputError, AssigneeNotFoundError } from "@/tracker/error"

type ResolvedIssueRef = {
  readonly ref: IssueRef
  readonly id: IssueId
}

const requireTeamId = (context: ResolvedContext): Effect.Effect<TeamId, ContextResolveError> =>
  requireTeam(context).pipe(Effect.map((team) => team.identity.id))

const resolveIssueId = (
  gateway: LinearGatewayShape,
  ref: IssueRef,
): Effect.Effect<IssueId, LinearApiError> =>
  isUuid(ref) ? Effect.succeed(issueId(ref)) : gateway.issue.id(ref)

const resolveIssueRef = (
  gateway: LinearGatewayShape,
  input: string,
): Effect.Effect<ResolvedIssueRef, LinearApiError | InvalidIssueRef> =>
  parseRefOrFail(input).pipe(
    Effect.flatMap((ref) => resolveIssueId(gateway, ref).pipe(Effect.map((id) => ({ ref, id })))),
  )

const resolveAssigneeId = (
  gateway: LinearGatewayShape,
  resolver: ContextResolver["Service"],
  context: ResolvedContext,
  value: string,
): Effect.Effect<
  UserId,
  ContextResolveError | LinearApiError | AssigneeInputError | AssigneeNotFoundError
> => {
  if (Str.toLowerCase(value) === "me") {
    return resolver.viewer(context).pipe(Effect.map((viewer) => viewer.id))
  }
  if (!isUuid(value)) {
    return Effect.fail(
      new AssigneeInputError({ message: "The --assignee flag accepts `me` or a user UUID." }),
    )
  }
  return gateway.user.byId(userId(value)).pipe(
    Effect.filterOrFail(
      (found): found is UserId => found !== undefined,
      () =>
        new AssigneeNotFoundError({
          id: userId(value),
          message: `No user with id ${value}.`,
        }),
    ),
  )
}

const resolvedName = <A>(values: ReadonlyMap<string, A>, name: string): Effect.Effect<A> => {
  const found = values.get(Str.toLowerCase(name))
  return found === undefined
    ? Effect.die(`The context resolver returned no name for ${name}.`)
    : Effect.succeed(found)
}

type NameResolutionError =
  | ContextLabelNotFoundError
  | ContextResolveError
  | ContextStateNotFoundError

const resolveStateName = Effect.fn("Tracker.resolveStateName")(function* resolveTrackerStateName(
  resolver: ContextResolver["Service"],
  context: ResolvedContext,
  name: string,
): Effect.fn.Return<TeamState, NameResolutionError> {
  const names = yield* resolver.resolveNames(context, { states: [name] })
  return yield* resolvedName(names.states, name)
})

const resolveLabelName = Effect.fn("Tracker.resolveLabelName")(function* resolveTrackerLabelName(
  resolver: ContextResolver["Service"],
  context: ResolvedContext,
  name: string,
): Effect.fn.Return<TeamLabel, NameResolutionError> {
  const names = yield* resolver.resolveNames(context, { labels: [name] })
  return yield* resolvedName(names.labels, name)
})

const resolveLabels = Effect.fn("Tracker.resolveLabels")(function* resolveTrackerLabels(
  resolver: ContextResolver["Service"],
  context: ResolvedContext,
  names: readonly string[],
): Effect.fn.Return<readonly TeamLabel[], NameResolutionError> {
  if (names.length === 0) {
    return []
  }
  const resolved = yield* resolver.resolveNames(context, { labels: names })
  return yield* Effect.forEach(names, (name) => resolvedName(resolved.labels, name), {
    concurrency: 1,
  })
})

export {
  requireTeamId,
  type ResolvedIssueRef,
  resolveAssigneeId,
  resolveIssueId,
  resolveIssueRef,
  resolveLabelName,
  resolveLabels,
  resolveStateName,
}
