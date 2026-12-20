import { Effect, Result, String as Str } from "effect"

import type { ContextResolveError } from "@/context/resolve/model"
import type { UserId } from "@/domain/id"
import type { Viewer } from "@/linear/decode/viewer"
import type { LinearApiError } from "@/linear/errors"
import type { LinearGatewayShape } from "@/linear/gateway"

import { isUuid, userId } from "@/domain/id"
import { AssigneeInputError, AssigneeNotFoundError } from "@/tracker/error"

type Assignee =
  | { readonly _tag: "Me" }
  | { readonly _tag: "None" }
  | { readonly _tag: "User"; readonly id: UserId }

type ResolvedAssignee =
  | { readonly _tag: "Me"; readonly id: UserId }
  | { readonly _tag: "None"; readonly id: null }
  | { readonly _tag: "User"; readonly id: UserId }

type AssigneeError = AssigneeInputError | AssigneeNotFoundError

type AssigneeDependencies = {
  readonly gateway: LinearGatewayShape
  readonly viewer: Effect.Effect<Viewer, ContextResolveError>
}

const parseAssignee = (value: string): Result.Result<Assignee, AssigneeInputError> => {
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

const decodeAssignee = (value: string): Effect.Effect<Assignee, AssigneeInputError> =>
  Effect.fromResult(parseAssignee(value))

const resolveAssignee = Effect.fn("Assignee.resolve")(function* resolveAssigneeValue(
  dependencies: AssigneeDependencies,
  value: string,
): Effect.fn.Return<ResolvedAssignee, ContextResolveError | LinearApiError | AssigneeError> {
  const assignee = yield* decodeAssignee(value)
  if (assignee._tag === "None") {
    return { _tag: "None", id: null }
  }
  if (assignee._tag === "Me") {
    const viewer = yield* dependencies.viewer
    return { _tag: "Me", id: viewer.id }
  }
  const found = yield* dependencies.gateway.user.byId(assignee.id)
  if (found === undefined) {
    return yield* new AssigneeNotFoundError({
      id: assignee.id,
      message: `No user with id ${assignee.id}.`,
    })
  }
  return { _tag: "User", id: found }
})

export {
  type Assignee,
  type AssigneeDependencies,
  type AssigneeError,
  parseAssignee,
  type ResolvedAssignee,
  resolveAssignee,
}
