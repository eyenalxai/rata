import type { CommentId } from "@/domain/id"
import type { Priority } from "@/domain/priority"
import type { IssueComment } from "@/linear/decode/issue"
import type { IssueSummary } from "@/tracker/model"

type IssueCreateOptions = {
  readonly title: string
  readonly body?: string | undefined
  readonly team?: string | undefined
  readonly labels?: readonly string[] | undefined
  readonly parent?: string | undefined
  readonly project?: string | undefined
  readonly state?: string | undefined
  readonly assignee?: string | undefined
  readonly priority?: Priority | undefined
}

type IssueCreateResult = {
  readonly issue: IssueSummary
}

type CommentCreateOptions = {
  readonly id?: CommentId | undefined
  readonly dedupeKey?: string | undefined
}

type CommentCreateResult = {
  readonly status: "created" | "skipped"
  readonly comment: IssueComment
}

export {
  type CommentCreateOptions,
  type CommentCreateResult,
  type IssueCreateOptions,
  type IssueCreateResult,
}
