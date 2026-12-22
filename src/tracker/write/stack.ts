import { Context, Effect, Layer } from "effect"

import type { LinearGatewayShape } from "@/linear/gateway"
import type { MutationRunner } from "@/linear/mutation"

import { ProjectService } from "@/api/project"
import { ContextResolver } from "@/context/resolve"
import { LinearGateway } from "@/linear/gateway"
import { makeGatewayMutationRunner } from "@/linear/mutation"
import { makeCommentWrites } from "@/tracker/write/comments"
import { makeIssueWriteResolvers } from "@/tracker/write/resolvers"

type IssueWriteStackShape = {
  readonly contexts: ContextResolver["Service"]
  readonly mutations: MutationRunner
  readonly resolvers: ReturnType<typeof makeIssueWriteResolvers>
  readonly comments: ReturnType<typeof makeCommentWrites>
}

type IssueCreateStack = Pick<IssueWriteStackShape, "contexts" | "mutations" | "resolvers">
type IssueApplyStack = Pick<IssueWriteStackShape, "comments" | "mutations" | "resolvers">
type IssuePublishStack = Pick<IssueWriteStackShape, "contexts" | "mutations" | "resolvers">

type IssueWriteStackInput = {
  readonly gateway: LinearGatewayShape
  readonly contexts: ContextResolver["Service"]
  readonly projects: ProjectService["Service"]
}

const makeIssueWriteStack = ({
  gateway,
  contexts,
  projects,
}: IssueWriteStackInput): IssueWriteStackShape => {
  // Writes use the raw transport on purpose: write documents stay in tracker/write/documents.ts and do not belong to the read gateway.
  const client = gateway.client
  const mutations = makeGatewayMutationRunner(gateway)
  const resolvers = makeIssueWriteResolvers({ client, mutations, contexts, gateway, projects })
  const comments = makeCommentWrites({ client, mutations, resolvers })
  return { contexts, mutations, resolvers, comments }
}

class IssueWriteStack extends Context.Service<IssueWriteStack, IssueWriteStackShape>()(
  "rata-cli/tracker/write/stack/IssueWriteStack",
) {}

const layer = Layer.effect(
  IssueWriteStack,
  Effect.gen(function* issueWriteStackLayer() {
    const gateway = yield* LinearGateway
    const contexts = yield* ContextResolver
    const projects = yield* ProjectService
    return IssueWriteStack.of(makeIssueWriteStack({ gateway, contexts, projects }))
  }),
)

export {
  type IssueApplyStack,
  type IssueCreateStack,
  type IssuePublishStack,
  IssueWriteStack,
  layer,
}
