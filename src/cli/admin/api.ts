import { Effect, Option, Stdio, String as Str } from "effect"
import { Flag } from "effect/cli"

import { findWriteOperation } from "@/cli/admin/query"
import { objectField, scalarField } from "@/cli/field/shape"
import { readStandardInput } from "@/cli/input"
import { jsonText } from "@/cli/output"
import { defineCommand, resourceOutput } from "@/cli/spec"
import { TrackerError } from "@/domain/error"
import { JsonValue } from "@/domain/json"
import { LinearGateway } from "@/linear/gateway"

const queryFlag = Flag.String("query").pipe(
  Flag.withDescription("GraphQL query. Reads standard input when absent"),
  Flag.optional,
)

const noQuery = (): TrackerError =>
  new TrackerError({
    code: "validation",
    message: "No GraphQL query.",
    hint: "Pass --query, or pipe a query on standard input.",
  })

const apiSpec = defineCommand("api", {
  summary: "Run a read-only GraphQL query against Linear",
  examples: [
    {
      command: 'rata admin api --query "query Viewer { viewer { id name } }"',
      description: "Read the viewer directly from Linear",
    },
    {
      command: "printf '%s' \"query Teams { teams { nodes { key name } } }\" | rata admin api",
      description: "Read a query from standard input",
    },
  ],
  input: { query: queryFlag },
  selectable: false,
  output: resourceOutput(objectField({ data: scalarField })),
  run: (input) =>
    Effect.gen(function* runApiQuery() {
      if (Option.isNone(input.query)) {
        const stdio = yield* Stdio.Stdio
        const interactive = yield* stdio.stdinIsTerminal
        if (interactive) {
          return yield* noQuery()
        }
      }
      const query = Option.isSome(input.query) ? input.query.value : yield* readStandardInput()
      if (Str.trim(query).length === 0) {
        return yield* noQuery()
      }
      const operation = findWriteOperation(query)
      if (operation !== null) {
        return yield* new TrackerError({
          code: "validation",
          message: `The admin api command rejects ${operation} operations.`,
          hint: "Send a read-only query or an anonymous selection set.",
        })
      }
      const gateway = yield* LinearGateway
      const data = yield* gateway.client.execute(query, {}, JsonValue)
      return {
        kind: "resource",
        value: { data },
        text: [yield* jsonText(data)],
      }
    }),
})

export { apiSpec }
