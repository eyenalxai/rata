import { commentFields, summaryFields } from "@/linear/documents/issue/fields"

const createIssueMutation = `mutation CreateIssue($input: IssueCreateInput!) {
  issueCreate(input: $input) {
    success
    issue {${summaryFields}
    }
  }
}`

const updateIssueMutation = `mutation UpdateIssue($id: String!, $input: IssueUpdateInput!) {
  issueUpdate(id: $id, input: $input) {
    success
    issue {${summaryFields}
    }
  }
}`

const createCommentMutation = `mutation CreateComment($input: CommentCreateInput!) {
  commentCreate(input: $input) {
    success
    comment { ${commentFields} }
  }
}`

const addLabelMutation = `mutation AddLabel($id: String!, $labelId: String!) {
  issueAddLabel(id: $id, labelId: $labelId) {
    success
    issue {${summaryFields}
    }
  }
}`

const removeLabelMutation = `mutation RemoveLabel($id: String!, $labelId: String!) {
  issueRemoveLabel(id: $id, labelId: $labelId) {
    success
    issue {${summaryFields}
    }
  }
}`

const createRelationMutation = `mutation IssueRelationCreate($input: IssueRelationCreateInput!) {
  issueRelationCreate(input: $input) {
    success
  }
}`

const deleteRelationMutation = `mutation IssueRelationDelete($id: String!) {
  issueRelationDelete(id: $id) {
    success
  }
}`

const attachGitHubPrMutation = `mutation AttachGitHubPr($issueId: String!, $url: String!) {
  attachmentLinkGitHubPR(issueId: $issueId, url: $url) {
    success
    attachment { id }
  }
}`

const commentByIdQuery = `query CommentById($filter: CommentFilter!, $first: Int!) {
  comments(filter: $filter, first: $first) {
    nodes { ${commentFields} }
    pageInfo { hasNextPage endCursor }
  }
}`

export {
  addLabelMutation,
  attachGitHubPrMutation,
  commentByIdQuery,
  createCommentMutation,
  createIssueMutation,
  createRelationMutation,
  deleteRelationMutation,
  removeLabelMutation,
  updateIssueMutation,
}
