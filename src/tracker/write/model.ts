import type { LabelNotFoundError } from "@/api/label"
import type { ProjectService } from "@/api/project"
import type {
  ProjectAlreadyDeletedError,
  ProjectNameAmbiguousError,
  ProjectNotFoundError,
} from "@/api/project/errors"
import type { TeamNotFoundError, TeamResolutionError } from "@/api/team"
import type { ContextLabelNotFoundError, ContextStateNotFoundError } from "@/context/model"
import type { ContextResolver } from "@/context/resolve"
import type { ContextResolveError } from "@/context/resolve/model"
import type { SectionBatchError } from "@/domain/body/section/batch"
import type { SectionLookupError } from "@/domain/body/section/model"
import type { ConflictError } from "@/domain/conflict"
import type { IssueId, LabelId } from "@/domain/id"
import type { InvalidIssueRef } from "@/domain/issue-ref"
import type { PlanStatus } from "@/domain/plan"
import type { Priority } from "@/domain/priority"
import type { RelationKind } from "@/domain/relation"
import type { LinearClientShape } from "@/linear/client"
import type { LinearApiError } from "@/linear/errors"
import type { LinearGatewayShape } from "@/linear/gateway"
import type { MutationRunner } from "@/linear/mutation"
import type { AssigneeInputError, AssigneeNotFoundError } from "@/tracker/error"
import type { IssueSummary } from "@/tracker/model"
import type { IssueRefNotFoundError } from "@/tracker/read/batch"

type IssueWriteDependencies = {
  readonly client: LinearClientShape
  readonly mutations: MutationRunner
  readonly contexts: ContextResolver["Service"]
  readonly gateway: LinearGatewayShape
  readonly projects: ProjectService["Service"]
}

type WriteStatus = PlanStatus

type ResolvedLabel = {
  readonly id: LabelId
  readonly name: string
}

type BulkWriteSuccess = {
  readonly identifier: string
  readonly status: "updated" | "skipped"
  readonly issue: IssueSummary
  readonly labels?: readonly string[] | undefined
}

type BulkWriteFailure = {
  readonly identifier: string
  readonly status: "failed"
  readonly error: IssueWriteFailure
}

type BulkWriteResult = BulkWriteSuccess | BulkWriteFailure

type IssueRelationChanges = {
  readonly blocks: readonly string[]
  readonly blockedBy: readonly string[]
  readonly related: readonly string[]
  readonly duplicate: readonly string[]
}

type ResolvedRelationTarget = {
  readonly kind: RelationKind
  readonly target: string
  readonly targetId: IssueId
}

type IssueWriteFailure =
  | AssigneeInputError
  | AssigneeNotFoundError
  | InvalidIssueRef
  | IssueRefNotFoundError
  | ConflictError
  | ContextLabelNotFoundError
  | ContextResolveError
  | ContextStateNotFoundError
  | LabelNotFoundError
  | LinearApiError
  | ProjectAlreadyDeletedError
  | ProjectNameAmbiguousError
  | ProjectNotFoundError
  | SectionBatchError
  | SectionLookupError
  | TeamNotFoundError
  | TeamResolutionError

type IssueCreatePlan = {
  readonly team: string
  readonly title: string
  readonly labels: readonly string[]
  readonly assignee: string | null
  readonly priority: Priority | null
}

export {
  type BulkWriteResult,
  type BulkWriteSuccess,
  type IssueCreatePlan,
  type IssueWriteDependencies,
  type IssueWriteFailure,
  type IssueRelationChanges,
  type ResolvedLabel,
  type ResolvedRelationTarget,
  type WriteStatus,
}
