import { Effect } from "effect"

import type { LinearClientShape } from "@/linear/client"
import type { LinearApiError } from "@/linear/errors"
import type { ClientSchema } from "@/linear/schema"

import { LinearInternalError } from "@/linear/errors"
import { maxRetries, retryPolicy } from "@/linear/retry"

type MutationValue<A> = {
  readonly success: boolean
  readonly entity: A | null
}

type MutationFailure<E> = (message: string) => E

type MutationSpec<S extends ClientSchema, A, E> = {
  readonly document: string
  readonly variables: Record<string, unknown>
  readonly response: S
  readonly select: (data: S["Type"]) => MutationValue<A>
  readonly message: string
  readonly failure?: MutationFailure<E>
}

type UnitMutationSpec<S extends ClientSchema, E> = {
  readonly document: string
  readonly variables: Record<string, unknown>
  readonly response: S
  readonly success: (data: S["Type"]) => boolean
  readonly message: string
  readonly failure?: MutationFailure<E>
}

type MutationRunner = {
  readonly run: <S extends ClientSchema, A, E = LinearInternalError>(
    spec: MutationSpec<S, A, E>,
  ) => Effect.Effect<A, LinearApiError | E>
  readonly runUnit: <S extends ClientSchema, E = LinearInternalError>(
    spec: UnitMutationSpec<S, E>,
  ) => Effect.Effect<void, LinearApiError | E>
}

const maxMutationRetryWaitSeconds = 30

const isRetryableMutationError = (error: LinearApiError): boolean =>
  error._tag === "LinearRateLimitError" &&
  (error.retryAfterSeconds === undefined || error.retryAfterSeconds <= maxMutationRetryWaitSeconds)

const mutationValue = <A>(success: boolean, entity: A | null): MutationValue<A> => ({
  success,
  entity,
})

const failureOf = <E>(
  failure: MutationFailure<E> | undefined,
  message: string,
): E | LinearInternalError =>
  failure === undefined ? new LinearInternalError({ message }) : failure(message)

const makeMutationRunner = (client: LinearClientShape): MutationRunner => {
  const attempt = <S extends ClientSchema>(
    document: string,
    variables: Record<string, unknown>,
    response: S,
  ): Effect.Effect<S["Type"], LinearApiError> =>
    client.executeMutationAttempt(document, variables, response).pipe(
      Effect.retry({
        while: isRetryableMutationError,
        times: maxRetries,
        schedule: retryPolicy,
      }),
    )

  const run = Effect.fn("Mutation.run")(function* runMutation<
    S extends ClientSchema,
    A,
    E = LinearInternalError,
  >(spec: MutationSpec<S, A, E>): Effect.fn.Return<A, LinearApiError | E> {
    const data = yield* attempt(spec.document, spec.variables, spec.response)
    const value = spec.select(data)
    if (!value.success || value.entity === null) {
      return yield* Effect.fail(failureOf(spec.failure, spec.message))
    }
    return value.entity
  })

  const runUnit = Effect.fn("Mutation.runUnit")(function* runUnitMutation<
    S extends ClientSchema,
    E = LinearInternalError,
  >(spec: UnitMutationSpec<S, E>): Effect.fn.Return<void, LinearApiError | E> {
    const data = yield* attempt(spec.document, spec.variables, spec.response)
    if (!spec.success(data)) {
      return yield* Effect.fail(failureOf(spec.failure, spec.message))
    }
    return undefined
  })

  return { run, runUnit }
}

type MutationGateway = {
  readonly client: LinearClientShape
}

const makeGatewayMutationRunner = (gateway: MutationGateway): MutationRunner =>
  makeMutationRunner(gateway.client)

export { makeGatewayMutationRunner, makeMutationRunner, type MutationRunner, mutationValue }
