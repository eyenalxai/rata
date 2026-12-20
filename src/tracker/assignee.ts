import { Effect, Result, String as Str } from "effect"

import type { ContextResolveError } from "@/context/resolve/model"
import type { UserId } from "@/domain/id"
import type { Viewer } from "@/linear/decode/viewer"
import type { LinearApiError } from "@/linear/errors"
import type { LinearGatewayShape } from "@/linear/gateway"

import { isUuid, userId } from "@/domain/id"
import { AssigneeInputError, AssigneeNotFoundError } from "@/tracker/error"

type AssigneeInput =
  | { readonly _tag: "Me" }
  | { readonly _tag: "None" }
  | { readonly _tag: "User"; readonly id: UserId }

type ResolvedAssignee =
  | { readonly id: null; readonly value: null }
  | { readonly id: UserId; readonly value: string }

type AssigneeError = AssigneeInputError | AssigneeNotFoundError

const noneAssignee: ResolvedAssignee = { id: null, value: null }

const parseAssignee = (value: string): Result.Result<AssigneeInput, AssigneeInputError> => {
  const normalized = Str.toLowerCase(value)
  if (normalized === "me") {
    return Result.succeed({ _tag: "Me" })
  }
  if (normalized === "none") {
    return Result.succeed({ _tag: "None" })
  }
  if (!isUuid(value)) {
    return Result.fail(
      new AssigneeInputError({
        message: "The assignee must be `me`, `none`, or a user UUID.",
      }),
    )
  }
  return Result.succeed({ _tag: "User", id: userId(value) })
}

const validateAssignee = (value: string): Effect.Effect<void, AssigneeInputError> =>
  Effect.fromResult(parseAssignee(value)).pipe(Effect.asVoid)

const resolveAssignee = Effect.fn("Assignee.resolve")(function* resolveAssigneeValue(
  gateway: LinearGatewayShape,
  viewer: Effect.Effect<Viewer, ContextResolveError>,
  value: string,
): Effect.fn.Return<ResolvedAssignee, ContextResolveError | LinearApiError | AssigneeError> {
  const assignee = yield* Effect.fromResult(parseAssignee(value))
  if (assignee._tag === "None") {
    return noneAssignee
  }
  if (assignee._tag === "Me") {
    const resolvedViewer = yield* viewer
    return { id: resolvedViewer.id, value: "me" }
  }
  const found = yield* gateway.user.byId(assignee.id)
  if (found === undefined) {
    return yield* new AssigneeNotFoundError({
      id: assignee.id,
      message: `No user with id ${assignee.id}.`,
    })
  }
  return { id: found, value: String(found) }
})

export {
  type AssigneeError,
  noneAssignee,
  type ResolvedAssignee,
  resolveAssignee,
  validateAssignee,
}
