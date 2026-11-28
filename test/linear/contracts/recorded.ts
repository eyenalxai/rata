import type { HttpClientRequest } from "effect/http"

import { operationName, responseViolations } from "@test/linear/contracts/selection"
import { Cause, Effect, Exit, Option, Redacted, Schema } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"

import type { LinearClientShape } from "@/linear/client"
import type { LinearApiError } from "@/linear/errors"

import { makeClient } from "@/linear/client"

type RecordedExchange = {
  readonly operation: string
  readonly response: unknown
}

type RecordedHttp = {
  readonly http: HttpClient.HttpClient
  readonly requests: readonly string[]
  readonly violations: readonly string[]
}

type RecordedClient = RecordedHttp & {
  readonly client: LinearClientShape
}

const RequestBody = Schema.Struct({ query: Schema.String })

const requestDocument = (request: HttpClientRequest.HttpClientRequest): string => {
  const body = request.body
  if (body._tag !== "Uint8Array") {
    return ""
  }
  const text = body.text ?? new TextDecoder().decode(body.body)
  const decoded = Schema.decodeOption(Schema.fromJsonString(RequestBody))(text)
  return Option.isSome(decoded) ? decoded.value.query : ""
}

const makeRecordedHttp = (exchange: RecordedExchange): RecordedHttp => {
  const requests: string[] = []
  const violations: string[] = []
  const http = HttpClient.make((request) =>
    Effect.sync(() => {
      const document = requestDocument(request)
      requests.push(document)
      const name = operationName(document)
      if (name !== exchange.operation) {
        violations.push(
          `Expected the ${exchange.operation} operation, got ${name ?? "an unknown operation"}.`,
        )
      }
      violations.push(...responseViolations(document, exchange.response))
      return HttpClientResponse.fromWeb(request, Response.json(exchange.response))
    }),
  )
  return { http, requests, violations }
}

const makeRecordedClient = (exchange: RecordedExchange): RecordedClient => {
  const recorded = makeRecordedHttp(exchange)
  return {
    client: makeClient(recorded.http, () => Effect.succeed(Redacted.make("test-key"))),
    http: recorded.http,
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
