import { Array as Arr, Duration, Effect, Option, Schema } from "effect"

import type { CommentId, IssueId } from "@/domain/id"
import type { LinearClientShape } from "@/linear/client"
import type { LinearApiError } from "@/linear/errors"
import type { WriteVisibility } from "@/tracker/write/write-types"

import { CommentId as CommentIdSchema, IssueId as IssueIdSchema } from "@/domain/id"
import { pageSize } from "@/linear/connection"
import { childTailQuery, commentTailQuery } from "@/tracker/write/documents"

const defaultWaitSeconds = 5
const pollInterval = Duration.millis(250)

const ChildTailResponse = Schema.Struct({
  issue: Schema.Struct({
    children: Schema.Struct({ nodes: Schema.Array(Schema.Struct({ id: IssueIdSchema })) }),
  }),
})

const CommentTailResponse = Schema.Struct({
  issue: Schema.Struct({
    comments: Schema.Struct({ nodes: Schema.Array(Schema.Struct({ id: CommentIdSchema })) }),
  }),
})

type VisibilityRead<A extends { readonly id: string }> = () => Effect.Effect<
  readonly A[],
  LinearApiError
>

type VisibilityDependencies = {
  readonly client: LinearClientShape
}

const verifyVisible = <A extends { readonly id: string }>(
  id: string,
  waitSeconds: number | undefined,
  read: VisibilityRead<A>,
): Effect.Effect<WriteVisibility> => {
  const seconds = waitSeconds ?? defaultWaitSeconds
  if (seconds <= 0) {
    return Effect.succeed(null)
  }
  const poll = Effect.gen(function* pollForVisibility() {
    while (true) {
      const nodes = yield* read().pipe(
        // The check is advisory, so a failed read cannot fail the write.
        Effect.orElseSucceed((): readonly A[] => []),
      )
      if (Arr.some(nodes, (node) => node.id === id)) {
        return true
      }
      yield* Effect.sleep(pollInterval)
    }
  })
  return poll.pipe(
    Effect.timeoutOption(Duration.seconds(seconds)),
    Effect.map(Option.getOrElse(() => false)),
  )
}

const makeVisibilityChecks = ({ client }: VisibilityDependencies) => {
  const waitForChild = Effect.fn("IssueWriter.waitForChild")(function* waitForChild(
    parentId: IssueId,
    childId: IssueId,
    waitSeconds: number | undefined,
  ) {
    return yield* verifyVisible(childId, waitSeconds, () =>
      client
        .execute(childTailQuery, { id: parentId, last: pageSize }, ChildTailResponse)
        .pipe(Effect.map((data) => data.issue.children.nodes)),
    )
  })

  const waitForComment = Effect.fn("IssueWriter.waitForComment")(function* waitForComment(
    issueId: IssueId,
    commentId: CommentId,
    waitSeconds: number | undefined,
  ) {
    return yield* verifyVisible(commentId, waitSeconds, () =>
      client
        .execute(commentTailQuery, { id: issueId, last: pageSize }, CommentTailResponse)
        .pipe(Effect.map((data) => data.issue.comments.nodes)),
    )
  })

  return { waitForChild, waitForComment }
}

export { makeVisibilityChecks, type VisibilityDependencies }
