import { Effect } from "effect"

import type { LinearClientShape } from "@/linear/client"
import type { LinearApiError } from "@/linear/errors"
import type { ClientSchema } from "@/linear/schema"

import { LinearInternalError } from "@/linear/errors"

type MutationValue<A> = {
  readonly success: boolean
  readonly entity: A | null
}

type MutationSpec<S extends ClientSchema, A> = {
  readonly document: string
  readonly variables: Record<string, unknown>
  readonly response: S
  readonly select: (data: S["Type"]) => MutationValue<A>
  readonly message: string
}

type UnitMutationSpec<S extends ClientSchema> = {
  readonly document: string
  readonly variables: Record<string, unknown>
  readonly response: S
  readonly success: (data: S["Type"]) => boolean
  readonly message: string
}

type MutationRunner = {
  readonly run: <S extends ClientSchema, A>(
    spec: MutationSpec<S, A>,
  ) => Effect.Effect<A, LinearApiError>
  readonly runUnit: <S extends ClientSchema>(
    spec: UnitMutationSpec<S>,
  ) => Effect.Effect<void, LinearApiError>
}

const mutationValue = <A>(success: boolean, entity: A | null): MutationValue<A> => ({
  success,
  entity,
})

const mutationError = (message: string): Effect.Effect<never, LinearApiError> =>
  Effect.fail(new LinearInternalError({ message }))

const makeMutationRunner = (client: LinearClientShape): MutationRunner => {
  const run = Effect.fn("LinearMutation.run")(function* runMutation<S extends ClientSchema, A>(
    spec: MutationSpec<S, A>,
  ): Effect.fn.Return<A, LinearApiError> {
    const data = yield* client.executeMutation(spec.document, spec.variables, spec.response)
    const value = spec.select(data)
    if (!value.success || value.entity === null) {
      return yield* mutationError(spec.message)
    }
    return value.entity
  })

  const runUnit = Effect.fn("LinearMutation.runUnit")(function* runUnitMutation<
    S extends ClientSchema,
  >(spec: UnitMutationSpec<S>): Effect.fn.Return<void, LinearApiError> {
    const data = yield* client.executeMutation(spec.document, spec.variables, spec.response)
    if (!spec.success(data)) {
      return yield* mutationError(spec.message)
    }
    return undefined
  })

  return { run, runUnit }
}

export {
  makeMutationRunner,
  type MutationRunner,
  type MutationSpec,
  mutationValue,
  type MutationValue,
  type UnitMutationSpec,
}
