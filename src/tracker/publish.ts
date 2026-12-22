import { Context, Effect, Layer } from "effect"

import type { IssuePublishShape, PublishDependencies } from "@/tracker/publish/model"

import { LinearGateway } from "@/linear/gateway"
import { executePublish } from "@/tracker/publish/execute"
import { dryRunPublish } from "@/tracker/publish/execute/results"
import { makePublishPlan } from "@/tracker/publish/plan"
import { IssueWriteStack } from "@/tracker/write/stack"

class IssuePublish extends Context.Service<IssuePublish, IssuePublishShape>()(
  "rata-cli/tracker/publish/IssuePublish",
) {}

const layer = Layer.effect(
  IssuePublish,
  Effect.gen(function* issuePublishLayer() {
    const stack = yield* IssueWriteStack
    const gateway = yield* LinearGateway
    const dependencies: PublishDependencies = {
      contexts: stack.contexts,
      gateway,
      mutations: stack.mutations,
      resolvers: stack.resolvers,
    }
    return IssuePublish.of({
      plan: (context, document) => makePublishPlan(dependencies, context, document),
      dryRun: dryRunPublish,
      execute: (plan) => executePublish(dependencies.mutations, plan),
    })
  }),
)

export { IssuePublish, layer }
