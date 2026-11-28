import { readRequest } from "@test/fake-linear/model"
import { operationName, responseViolations } from "@test/linear/contracts/selection"
import { Cause, Effect, Exit, Redacted } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"

import type { LinearClientShape } from "@/linear/client"
import type { LinearApiError } from "@/linear/errors"

import { makeClient } from "@/linear/client"

type RecordedExchange = {
  readonly operation: string
  readonly variables: Record<string, unknown>
  readonly response: unknown
}

type RecordedHttp = {
  readonly http: HttpClient.HttpClient
  readonly requests: readonly string[]
  readonly violations: readonly string[]
}

type RecordedClient = {
  readonly client: LinearClientShape
  readonly requests: readonly string[]
  readonly violations: readonly string[]
}

const show = (value: unknown): string => JSON.stringify(value) ?? String(value)

const makeRecordedHttp = (exchange: RecordedExchange): RecordedHttp => {
  const requests: string[] = []
  const violations: string[] = []
  const http = HttpClient.make((request) =>
    Effect.sync(() => {
      const body = readRequest(request)
      requests.push(body.query)
      const name = operationName(body.query)
      if (name !== exchange.operation) {
        violations.push(
          `Expected the ${exchange.operation} operation, got ${name ?? "an unknown operation"}.`,
        )
      }
      for (const [key, expected] of Object.entries(exchange.variables)) {
        const actual = body.variables[key]
        if (!Bun.deepEquals(actual, expected)) {
          violations.push(`Expected variable ${key} to be ${show(expected)}, saw ${show(actual)}.`)
        }
      }
      violations.push(...responseViolations(body.query, exchange.response))
      return HttpClientResponse.fromWeb(request, Response.json(exchange.response))
    }),
  )
  return { http, requests, violations }
}

const makeRecordedClient = (exchange: RecordedExchange): RecordedClient => {
  const recorded = makeRecordedHttp(exchange)
  return {
    client: makeClient(recorded.http, () => Effect.succeed(Redacted.make("test-key"))),
    requests: recorded.requests,
    violations: recorded.violations,
  }
}

const runRecorded = async <A>(
  exchange: RecordedExchange,
  operation: (client: LinearClientShape) => Effect.Effect<A, LinearApiError>,
): Promise<A> => {
  const recorded = makeRecordedClient(exchange)
  const exit = await Effect.runPromiseExit(operation(recorded.client))
  const problems = [...recorded.violations]
  if (recorded.requests.length !== 1) {
    problems.push(`Expected one request, saw ${recorded.requests.length}.`)
  }
  if (Exit.isFailure(exit)) {
    throw new Error([...problems, `The operation failed.\n${Cause.pretty(exit.cause)}`].join("\n"))
  }
  if (problems.length > 0) {
    throw new Error(problems.join("\n"))
  }
  return exit.value
}

export { type RecordedExchange, runRecorded }
