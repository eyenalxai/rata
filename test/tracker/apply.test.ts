import { runTest } from "@test/app"
import { seed } from "@test/apply/fixtures"
import { makeMemoryGateway } from "@test/fake-linear/gateway/memory"
import { describe, expect, test } from "bun:test"
import { Effect } from "effect"

import type { ApplyDocument } from "@/domain/apply"
import type { LinearGatewayShape } from "@/linear/gateway"

import { ContextResolver } from "@/context/resolve"
import { IssueApply } from "@/tracker/apply"

const repositories = [{ key: process.cwd(), team: "RAT" }]

describe("IssueApply planning", () => {
  test("rejects a comment with an empty dedupe key before reading the issue", async () => {
    const base = makeMemoryGateway(seed())
    let reads = 0
    const gateway: LinearGatewayShape = {
      ...base,
      issue: {
        ...base.issue,
        workingSet: (refs, options) => {
          reads += 1
          return base.issue.workingSet(refs, options)
        },
      },
    }
    const document: ApplyDocument = {
      comment: { body: "No key.", dedupeKey: "" },
    }

    const error = await runTest(
      { gateway, repositories },
      Effect.gen(function* planUnkeyed() {
        const resolver = yield* ContextResolver
        const context = yield* resolver.resolve({ viewer: true })
        const apply = yield* IssueApply
        return yield* Effect.flip(apply.plan(context, "RAT-1", document))
      }),
    )

    expect(reads).toBe(0)
    expect(error).toMatchObject({ code: "validation", message: "The comment needs a dedupeKey." })
  })
})
