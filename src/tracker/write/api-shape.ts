import type { Effect } from "effect"

import type { ResolvedContext } from "@/context/model"
import type { IssueCreatePlan, IssueWriteFailure } from "@/tracker/write/model"
import type { IssueCreateOptions, IssueCreateResult } from "@/tracker/write/write-types"

type IssueWriterShape = {
  readonly create: (
    context: ResolvedContext,
    options: IssueCreateOptions,
  ) => Effect.Effect<IssueCreateResult, IssueWriteFailure>
  readonly planCreate: (
    context: ResolvedContext,
    options: IssueCreateOptions,
  ) => Effect.Effect<IssueCreatePlan, IssueWriteFailure>
}

export { type IssueWriterShape }
