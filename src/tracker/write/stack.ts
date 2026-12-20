import { Context, Effect, Layer } from "effect"

import type { LinearClientShape } from "@/linear/client"
import type { LinearGatewayShape } from "@/linear/gateway"
import type { MutationRunner } from "@/linear/mutation"

import { ContextResolver } from "@/context/resolve"
import { LinearGateway } from "@/linear/gateway"
import { makeMutationRunner } from "@/linear/mutation"
import { makeCommentWrites } from "@/tracker/write/comments"
import { makeIssueWriteResolvers } from "@/tracker/write/resolvers"

type IssueWriteStackShape = {
  readonly client: LinearClientShape
  readonly mutations: MutationRunner
  readonly contexts: ContextResolver["Service"]
  readonly gateway: LinearGatewayShape
  readonly resolvers: ReturnType<typeof makeIssueWriteResolvers>
  readonly comments: ReturnType<typeof makeCommentWrites>
}

type IssueWriteStackInput = {
  readonly gateway: LinearGatewayShape
  readonly contexts: ContextResolver["Service"]
}

const makeIssueWriteStack = ({ gateway, contexts }: IssueWriteStackInput): IssueWriteStackShape => {
  // Writes use the raw transport on purpose: the read gateway exposes its client, and the write documents stay in tracker/write/documents.ts until a write gateway lands.
  const client = gateway.client
  const mutations = makeMutationRunner(client)
  const resolvers = makeIssueWriteResolvers({ client, mutations, contexts, gateway })
  const comments = makeCommentWrites({ client, mutations, resolvers })
  return { client, mutations, contexts, gateway, resolvers, comments }
}

class IssueWriteStack extends Context.Service<IssueWriteStack, IssueWriteStackShape>()(
  "rata-cli/tracker/write/stack/IssueWriteStack",
) {}

const layer = Layer.effect(
  IssueWriteStack,
  Effect.gen(function* issueWriteStackLayer() {
    const gateway = yield* LinearGateway
    const contexts = yield* ContextResolver
    return IssueWriteStack.of(makeIssueWriteStack({ gateway, contexts }))
  }),
)

export { IssueWriteStack, type IssueWriteStackShape, layer, makeIssueWriteStack }
