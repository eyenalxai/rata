import { Context, Effect, Layer } from "effect"

import type { IssueWriterShape } from "@/tracker/write/api-shape"

import { makeCreateWrites } from "@/tracker/write/create"
import { IssueWriteStack } from "@/tracker/write/stack"

class IssueWriter extends Context.Service<IssueWriter, IssueWriterShape>()(
  "rata-cli/tracker/write/IssueWriter",
) {}

const layer = Layer.effect(
  IssueWriter,
  Effect.gen(function* issueWriterLayer() {
    const stack = yield* IssueWriteStack
    return IssueWriter.of(
      makeCreateWrites({
        contexts: stack.contexts,
        mutations: stack.mutations,
        resolvers: stack.resolvers,
      }),
    )
  }),
)

export { IssueWriter, layer }
