import { Schema } from "effect"

import {
  CommentId,
  IssueId,
  LabelId,
  ProjectId,
  TeamId,
  UserId,
  WorkflowStateId,
} from "@/domain/id"
import { PriorityValueSchema } from "@/domain/priority"
import { RelationTypeSchema } from "@/domain/relation"
import { StateTypeSchema } from "@/domain/workflow-state"

const IssueUpdateInput = Schema.Struct({
  title: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.NullOr(Schema.String)),
  stateId: Schema.optionalKey(WorkflowStateId),
  priority: Schema.optionalKey(PriorityValueSchema),
  assigneeId: Schema.optionalKey(Schema.NullOr(UserId)),
  projectId: Schema.optionalKey(Schema.NullOr(ProjectId)),
  parentId: Schema.optionalKey(Schema.NullOr(IssueId)),
})
type IssueUpdateInput = typeof IssueUpdateInput.Type

const IssueCreateInput = Schema.Struct({
  id: Schema.optionalKey(IssueId),
  teamId: TeamId,
  title: Schema.String,
  description: Schema.optionalKey(Schema.NullOr(Schema.String)),
  parentId: Schema.optionalKey(Schema.NullOr(IssueId)),
  projectId: Schema.optionalKey(Schema.NullOr(ProjectId)),
  labelIds: Schema.optionalKey(Schema.Array(LabelId)),
  stateId: Schema.optionalKey(Schema.NullOr(WorkflowStateId)),
  assigneeId: Schema.optionalKey(Schema.NullOr(UserId)),
  priority: Schema.optionalKey(PriorityValueSchema),
})
type IssueCreateInput = typeof IssueCreateInput.Type

const IssueBatchCreateInput = Schema.Struct({
  issues: Schema.Array(IssueCreateInput),
})
type IssueBatchCreateInput = typeof IssueBatchCreateInput.Type

const CommentCreateInput = Schema.Struct({
  issueId: IssueId,
  body: Schema.String,
  id: Schema.optionalKey(CommentId),
})
type CommentCreateInput = typeof CommentCreateInput.Type

const IssueRelationCreateInput = Schema.Struct({
  issueId: IssueId,
  relatedIssueId: IssueId,
  type: RelationTypeSchema,
})
type IssueRelationCreateInput = typeof IssueRelationCreateInput.Type

const IssueLabelCreateInput = Schema.Struct({
  name: Schema.String,
  teamId: TeamId,
  color: Schema.optionalKey(Schema.String),
})
type IssueLabelCreateInput = typeof IssueLabelCreateInput.Type

const IssueLabelUpdateInput = Schema.Struct({
  name: Schema.optionalKey(Schema.String),
  color: Schema.optionalKey(Schema.String),
})
type IssueLabelUpdateInput = typeof IssueLabelUpdateInput.Type

const ProjectCreateInput = Schema.Struct({
  name: Schema.String,
  teamIds: Schema.Array(TeamId),
  description: Schema.optionalKey(Schema.String),
})
type ProjectCreateInput = typeof ProjectCreateInput.Type

const TeamCreateInput = Schema.Struct({
  name: Schema.String,
  key: Schema.optionalKey(Schema.String),
  description: Schema.optionalKey(Schema.String),
  timezone: Schema.optionalKey(Schema.String),
})
type TeamCreateInput = typeof TeamCreateInput.Type

const TeamUpdateInput = Schema.Struct({
  timezone: Schema.String,
})
type TeamUpdateInput = typeof TeamUpdateInput.Type

const CommentFilter = Schema.Struct({
  id: Schema.Struct({ eq: CommentId }),
})
type CommentFilter = typeof CommentFilter.Type

const ProjectFilter = Schema.Struct({
  accessibleTeams: Schema.Struct({
    some: Schema.Struct({
      id: Schema.Struct({ eq: TeamId }),
    }),
  }),
})
type ProjectFilter = typeof ProjectFilter.Type

const IssueFilterPart = Schema.Struct({
  team: Schema.optionalKey(Schema.Struct({ id: Schema.Struct({ eq: TeamId }) })),
  state: Schema.optionalKey(
    Schema.Struct({
      name: Schema.optionalKey(Schema.Struct({ eqIgnoreCase: Schema.String })),
      type: Schema.optionalKey(
        Schema.Struct({
          eq: Schema.optionalKey(StateTypeSchema),
          nin: Schema.optionalKey(Schema.Array(StateTypeSchema)),
        }),
      ),
    }),
  ),
  priority: Schema.optionalKey(Schema.Struct({ eq: PriorityValueSchema })),
  labels: Schema.optionalKey(
    Schema.Struct({
      some: Schema.Struct({ name: Schema.Struct({ eqIgnoreCase: Schema.String }) }),
    }),
  ),
  assignee: Schema.optionalKey(
    Schema.Struct({
      id: Schema.optionalKey(Schema.Struct({ eq: UserId })),
      null: Schema.optionalKey(Schema.Literal(true)),
    }),
  ),
  project: Schema.optionalKey(
    Schema.Struct({
      id: Schema.optionalKey(Schema.Struct({ eq: Schema.String })),
      name: Schema.optionalKey(Schema.Struct({ eqIgnoreCase: Schema.String })),
    }),
  ),
  parent: Schema.optionalKey(Schema.Struct({ id: Schema.Struct({ eq: IssueId }) })),
  or: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        title: Schema.optionalKey(Schema.Struct({ containsIgnoreCase: Schema.String })),
        description: Schema.optionalKey(Schema.Struct({ containsIgnoreCase: Schema.String })),
      }),
    ),
  ),
  hasBlockedByRelations: Schema.optionalKey(Schema.Struct({ eq: Schema.Literal(false) })),
  id: Schema.optionalKey(Schema.Struct({ in: Schema.Array(Schema.String) })),
})
type IssueFilterPart = typeof IssueFilterPart.Type

const IssueFilter = Schema.Struct({
  ...IssueFilterPart.fields,
  and: Schema.optionalKey(Schema.Array(IssueFilterPart)),
})
type IssueFilter = typeof IssueFilter.Type

const IssueSortInput = Schema.Struct({
  priority: Schema.optionalKey(
    Schema.Struct({
      order: Schema.Literal("Ascending"),
      noPriorityFirst: Schema.Boolean,
      usePrioritySortOrderTiebreaker: Schema.Boolean,
    }),
  ),
  createdAt: Schema.optionalKey(Schema.Struct({ order: Schema.Literal("Ascending") })),
})
type IssueSortInput = typeof IssueSortInput.Type

export {
  CommentCreateInput,
  CommentFilter,
  IssueBatchCreateInput,
  IssueCreateInput,
  IssueFilter,
  IssueFilterPart,
  IssueLabelCreateInput,
  IssueLabelUpdateInput,
  IssueRelationCreateInput,
  IssueSortInput,
  IssueUpdateInput,
  ProjectCreateInput,
  ProjectFilter,
  TeamCreateInput,
  TeamUpdateInput,
}
