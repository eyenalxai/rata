import { Schema } from "effect"

import {
  AttachmentId,
  CommentId,
  IssueId,
  ProjectId,
  RelationId,
  TeamId,
  UserId,
} from "@/domain/id"
import { JsonObject } from "@/domain/json"
import { LabelValue } from "@/domain/label"
import { PriorityFromValue } from "@/domain/priority"
import { RelationTypeSchema } from "@/domain/relation"
import { WorkflowState as WorkflowStateSchema, WorkflowStateNode } from "@/domain/workflow-state"
import { PageInfo } from "@/linear/decode/page"

const IssueState = WorkflowStateSchema
type IssueState = typeof IssueState.Type

const IssueUser = Schema.Struct({
  id: UserId,
  name: Schema.String,
  displayName: Schema.String,
})
type IssueUser = typeof IssueUser.Type

const IssueLabel = LabelValue
type IssueLabel = typeof IssueLabel.Type

const IssueProject = Schema.Struct({
  id: ProjectId,
  name: Schema.String,
})
type IssueProject = typeof IssueProject.Type

const IssueParent = Schema.Struct({
  id: IssueId,
  identifier: Schema.String,
  title: Schema.String,
})
type IssueParent = typeof IssueParent.Type

const IssueTeam = Schema.Struct({
  id: TeamId,
  key: Schema.String,
  name: Schema.String,
})
type IssueTeam = typeof IssueTeam.Type

const IssueChild = Schema.Struct({
  id: IssueId,
  identifier: Schema.String,
  title: Schema.String,
  state: IssueState,
})
type IssueChild = typeof IssueChild.Type

const IssueLabelNodes = Schema.Struct({ nodes: Schema.Array(IssueLabel) })

const IssueLabelConnection = Schema.Struct({
  nodes: Schema.Array(IssueLabel),
  pageInfo: PageInfo,
})

const IssueRelation = Schema.Struct({
  id: RelationId,
  type: RelationTypeSchema,
  relatedIssue: IssueChild,
})
type IssueRelation = typeof IssueRelation.Type

const IssueInverseRelation = Schema.Struct({
  id: RelationId,
  type: RelationTypeSchema,
  issue: IssueChild,
})
type IssueInverseRelation = typeof IssueInverseRelation.Type

const IssueRelationConnection = Schema.Struct({
  nodes: Schema.Array(IssueRelation),
  pageInfo: PageInfo,
})

const IssueInverseRelationConnection = Schema.Struct({
  nodes: Schema.Array(IssueInverseRelation),
  pageInfo: PageInfo,
})

const IssueAttachment = Schema.Struct({
  id: AttachmentId,
  title: Schema.String,
  subtitle: Schema.NullOr(Schema.String),
  url: Schema.String,
  sourceType: Schema.NullOr(Schema.String),
  createdAt: Schema.String,
  metadata: Schema.optionalKey(JsonObject),
})
type IssueAttachment = typeof IssueAttachment.Type
const IssueAttachmentConnection = Schema.Struct({
  nodes: Schema.Array(IssueAttachment),
  pageInfo: PageInfo,
})
const IssueComment = Schema.Struct({
  id: CommentId,
  body: Schema.String,
  createdAt: Schema.String,
  user: Schema.NullOr(IssueUser),
})
type IssueComment = typeof IssueComment.Type
const IssueCommentConnection = Schema.Struct({
  nodes: Schema.Array(IssueComment),
  pageInfo: PageInfo,
})

const IssueSummaryNode = Schema.Struct({
  id: IssueId,
  identifier: Schema.String,
  title: Schema.String,
  url: Schema.String,
  state: IssueState,
  priority: PriorityFromValue,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  assignee: Schema.NullOr(IssueUser),
  project: Schema.NullOr(IssueProject),
  parent: Schema.NullOr(IssueParent),
  labels: IssueLabelNodes,
  relations: Schema.optionalKey(IssueRelationConnection),
  inverseRelations: Schema.optionalKey(IssueInverseRelationConnection),
})
type IssueSummaryNode = typeof IssueSummaryNode.Type

const IssueIdResponse = Schema.Struct({ issue: Schema.Struct({ id: IssueId }) })

const IssueSummaryResponse = Schema.Struct({ issue: IssueSummaryNode })

const IssueTeamResponse = Schema.Struct({
  issue: Schema.Struct({ team: Schema.Struct({ id: TeamId }) }),
})

const LabelsResponse = Schema.Struct({
  issue: Schema.Struct({ labels: IssueLabelConnection }),
})

const CommentByIdResponse = Schema.Struct({ comments: IssueCommentConnection })

const WorkflowState = WorkflowStateNode
type WorkflowState = typeof WorkflowState.Type

const IssueMutationPayload = Schema.Struct({
  success: Schema.Boolean,
  issue: Schema.NullOr(IssueSummaryNode),
})

const CommentMutationPayload = Schema.Struct({
  success: Schema.Boolean,
  comment: Schema.NullOr(IssueComment),
})

const CreateIssueResponse = Schema.Struct({ issueCreate: IssueMutationPayload })

const IssueBatchCreateResponse = Schema.Struct({
  issueBatchCreate: Schema.Struct({
    success: Schema.Boolean,
    issues: Schema.Array(IssueSummaryNode),
  }),
})

const UpdateIssueResponse = Schema.Struct({ issueUpdate: IssueMutationPayload })

const AddLabelResponse = Schema.Struct({ issueAddLabel: IssueMutationPayload })

const RemoveLabelResponse = Schema.Struct({ issueRemoveLabel: IssueMutationPayload })

const CreateCommentResponse = Schema.Struct({ commentCreate: CommentMutationPayload })

const RelationPayload = Schema.Struct({ success: Schema.Boolean })

const CreateRelationResponse = Schema.Struct({ issueRelationCreate: RelationPayload })

const DeleteRelationResponse = Schema.Struct({ issueRelationDelete: RelationPayload })

export {
  AddLabelResponse,
  CommentByIdResponse,
  CreateCommentResponse,
  CreateIssueResponse,
  CreateRelationResponse,
  DeleteRelationResponse,
  IssueAttachmentConnection,
  type IssueAttachment,
  IssueBatchCreateResponse,
  type IssueChild,
  type IssueComment,
  IssueCommentConnection,
  IssueIdResponse,
  type IssueInverseRelation,
  IssueInverseRelationConnection,
  type IssueLabel,
  IssueLabelConnection,
  type IssueParent,
  type IssueProject,
  type IssueRelation,
  IssueRelationConnection,
  type IssueState,
  IssueSummaryNode,
  IssueSummaryResponse,
  IssueTeamResponse,
  type IssueTeam,
  type IssueUser,
  LabelsResponse,
  RemoveLabelResponse,
  UpdateIssueResponse,
  type WorkflowState,
}
