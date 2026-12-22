import { Schema } from "effect"

import { IssueId, LabelId, ProjectId, RelationId, TeamId, UserId } from "@/domain/id"
import {
  CommentCreateInput,
  CommentFilter,
  IssueBatchCreateInput,
  IssueCreateInput,
  IssueFilter,
  IssueLabelCreateInput,
  IssueLabelUpdateInput,
  IssueRelationCreateInput,
  IssueSortInput,
  IssueUpdateInput,
  ProjectCreateInput,
  ProjectFilter,
  TeamCreateInput,
  TeamUpdateInput,
} from "@/linear/input"

const PageVariables = Schema.Struct({
  first: Schema.Int,
  after: Schema.NullOr(Schema.String),
})
type PageVariables = typeof PageVariables.Type

const pageFields = PageVariables.fields

const TeamsVariables = PageVariables
type TeamsVariables = typeof TeamsVariables.Type

const TeamByKeyVariables = Schema.Struct({
  ...pageFields,
  key: Schema.String,
})
type TeamByKeyVariables = typeof TeamByKeyVariables.Type

const TeamByNameVariables = Schema.Struct({
  ...pageFields,
  name: Schema.String,
})
type TeamByNameVariables = typeof TeamByNameVariables.Type

const TeamByIdVariables = Schema.Struct({
  ...pageFields,
  id: TeamId,
})
type TeamByIdVariables = typeof TeamByIdVariables.Type

const TeamStatesVariables = Schema.Struct({
  ...pageFields,
  teamId: TeamId,
})
type TeamStatesVariables = typeof TeamStatesVariables.Type

const TeamMembersVariables = Schema.Struct({
  ...pageFields,
  teamId: TeamId,
})
type TeamMembersVariables = typeof TeamMembersVariables.Type

const TeamLabelsVariables = Schema.Struct({
  ...pageFields,
  teamId: TeamId,
})
type TeamLabelsVariables = typeof TeamLabelsVariables.Type

const UserByIdVariables = Schema.Struct({
  id: UserId,
})
type UserByIdVariables = typeof UserByIdVariables.Type

const LabelListVariables = Schema.Struct({
  ...pageFields,
  teamId: TeamId,
})
type LabelListVariables = typeof LabelListVariables.Type

const ProjectListVariables = Schema.Struct({
  ...pageFields,
  includeArchived: Schema.Boolean,
  filter: Schema.optionalKey(ProjectFilter),
})
type ProjectListVariables = typeof ProjectListVariables.Type

const ProjectByIdVariables = Schema.Struct({
  id: ProjectId,
  includeArchived: Schema.Boolean,
})
type ProjectByIdVariables = typeof ProjectByIdVariables.Type

const IssueRefVariables = Schema.Struct({
  id: Schema.String,
})
type IssueRefVariables = typeof IssueRefVariables.Type

const IssueLabelsVariables = Schema.Struct({
  ...pageFields,
  id: Schema.String,
})
type IssueLabelsVariables = typeof IssueLabelsVariables.Type

const IssueListVariables = Schema.Struct({
  ...pageFields,
  filter: Schema.optionalKey(IssueFilter),
  sort: Schema.optionalKey(Schema.Array(IssueSortInput)),
})
type IssueListVariables = typeof IssueListVariables.Type

const IssueSearchVariables = Schema.Struct({
  ...pageFields,
  term: Schema.String,
  filter: Schema.optionalKey(IssueFilter),
})
type IssueSearchVariables = typeof IssueSearchVariables.Type

const IssueWorkingSetVariables = Schema.Struct({
  ...pageFields,
  filter: Schema.optionalKey(IssueFilter),
})
type IssueWorkingSetVariables = typeof IssueWorkingSetVariables.Type

const IssueRefsVariables = Schema.Struct({
  ...pageFields,
  filter: Schema.optionalKey(IssueFilter),
})
type IssueRefsVariables = typeof IssueRefsVariables.Type

const IssueRelationsVariables = Schema.Struct({
  ...pageFields,
  id: IssueId,
})
type IssueRelationsVariables = typeof IssueRelationsVariables.Type

const IssueRelationsWithInverseVariables = Schema.Struct({
  first: Schema.Int,
  id: IssueId,
})
type IssueRelationsWithInverseVariables = typeof IssueRelationsWithInverseVariables.Type

const CommentByIdVariables = Schema.Struct({
  filter: CommentFilter,
  first: Schema.Int,
})
type CommentByIdVariables = typeof CommentByIdVariables.Type

const AliasVariables = Schema.Record(Schema.String, Schema.String)
type AliasVariables = typeof AliasVariables.Type

const CreateIssueVariables = Schema.Struct({
  input: IssueCreateInput,
})
type CreateIssueVariables = typeof CreateIssueVariables.Type

const UpdateIssueVariables = Schema.Struct({
  id: IssueId,
  input: IssueUpdateInput,
})
type UpdateIssueVariables = typeof UpdateIssueVariables.Type

const CreateCommentVariables = Schema.Struct({
  input: CommentCreateInput,
})
type CreateCommentVariables = typeof CreateCommentVariables.Type

const IssueLabelVariables = Schema.Struct({
  id: IssueId,
  labelId: LabelId,
})
type IssueLabelVariables = typeof IssueLabelVariables.Type

const CreateRelationVariables = Schema.Struct({
  input: IssueRelationCreateInput,
})
type CreateRelationVariables = typeof CreateRelationVariables.Type

const DeleteRelationVariables = Schema.Struct({
  id: RelationId,
})
type DeleteRelationVariables = typeof DeleteRelationVariables.Type

const AttachGitHubPrVariables = Schema.Struct({
  issueId: IssueId,
  url: Schema.String,
})
type AttachGitHubPrVariables = typeof AttachGitHubPrVariables.Type

const IssueBatchCreateVariables = Schema.Struct({
  input: IssueBatchCreateInput,
})
type IssueBatchCreateVariables = typeof IssueBatchCreateVariables.Type

const CreateLabelVariables = Schema.Struct({
  input: IssueLabelCreateInput,
})
type CreateLabelVariables = typeof CreateLabelVariables.Type

const UpdateLabelVariables = Schema.Struct({
  id: Schema.String,
  input: IssueLabelUpdateInput,
})
type UpdateLabelVariables = typeof UpdateLabelVariables.Type

const ProjectCreateVariables = Schema.Struct({
  input: ProjectCreateInput,
})
type ProjectCreateVariables = typeof ProjectCreateVariables.Type

const ProjectIdVariables = Schema.Struct({
  id: ProjectId,
})
type ProjectIdVariables = typeof ProjectIdVariables.Type

const TeamCreateVariables = Schema.Struct({
  input: TeamCreateInput,
  copySettingsFromTeamId: Schema.optionalKey(TeamId),
})
type TeamCreateVariables = typeof TeamCreateVariables.Type

const TeamUpdateVariables = Schema.Struct({
  id: TeamId,
  input: TeamUpdateInput,
})
type TeamUpdateVariables = typeof TeamUpdateVariables.Type

const TeamDeleteVariables = Schema.Struct({
  id: TeamId,
})
type TeamDeleteVariables = typeof TeamDeleteVariables.Type

export {
  AliasVariables,
  AttachGitHubPrVariables,
  CommentByIdVariables,
  CreateCommentVariables,
  CreateIssueVariables,
  CreateLabelVariables,
  CreateRelationVariables,
  DeleteRelationVariables,
  IssueBatchCreateVariables,
  IssueLabelVariables,
  IssueLabelsVariables,
  IssueListVariables,
  IssueRefVariables,
  IssueRefsVariables,
  IssueRelationsVariables,
  IssueRelationsWithInverseVariables,
  IssueSearchVariables,
  IssueWorkingSetVariables,
  LabelListVariables,
  PageVariables,
  ProjectByIdVariables,
  ProjectCreateVariables,
  ProjectIdVariables,
  ProjectListVariables,
  TeamByIdVariables,
  TeamByKeyVariables,
  TeamByNameVariables,
  TeamCreateVariables,
  TeamDeleteVariables,
  TeamLabelsVariables,
  TeamMembersVariables,
  TeamStatesVariables,
  TeamsVariables,
  TeamUpdateVariables,
  UpdateIssueVariables,
  UpdateLabelVariables,
  UserByIdVariables,
}
