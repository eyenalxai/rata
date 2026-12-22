import { Array as Arr, String as Str } from "effect"

import type { JsonObject, JsonValue } from "@/domain/json"

type AttachmentLike = {
  readonly title: string
  readonly url: string
  readonly sourceType: string | null
  readonly metadata?: JsonObject | undefined
}

type PullRequest = {
  readonly source: "linear"
  readonly number: number | null
  readonly repo: string | null
  readonly url: string
  readonly title: string
  readonly status: string | null
  readonly draft: boolean | null
  readonly reviews: JsonValue
  readonly hasConflicts: boolean | null
  readonly mergedAt: string | null
  readonly closedAt: string | null
  readonly checks: null
  readonly mergeCommit: null
}

const githubSource = "github"

const metadataOf = (attachment: AttachmentLike): JsonObject => attachment.metadata ?? {}

const stringField = (metadata: JsonObject, key: string): string | null => {
  const value = metadata[key]
  return typeof value === "string" ? value : null
}

const numberField = (metadata: JsonObject, key: string): number | null => {
  const value = metadata[key]
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

const booleanField = (metadata: JsonObject, key: string): boolean | null => {
  const value = metadata[key]
  return typeof value === "boolean" ? value : null
}

const repoField = (metadata: JsonObject): string | null => {
  const repo = stringField(metadata, "repo")
  if (repo !== null) {
    return repo
  }
  const login = stringField(metadata, "repoLogin")
  const name = stringField(metadata, "repoName")
  return login === null || name === null ? null : `${login}/${name}`
}

const toPullRequest = (attachment: AttachmentLike): PullRequest => {
  const metadata = metadataOf(attachment)
  return {
    source: "linear",
    number: numberField(metadata, "number"),
    repo: repoField(metadata),
    url: attachment.url,
    title: attachment.title,
    status: stringField(metadata, "status"),
    draft: booleanField(metadata, "draft"),
    reviews: metadata.reviews ?? null,
    hasConflicts: booleanField(metadata, "hasConflicts"),
    mergedAt: stringField(metadata, "mergedAt"),
    closedAt: stringField(metadata, "closedAt"),
    checks: null,
    mergeCommit: null,
  }
}

const pullRequests = (attachments: readonly AttachmentLike[]): readonly PullRequest[] =>
  Arr.map(
    Arr.filter(
      attachments,
      (attachment) =>
        attachment.sourceType !== null && Str.toLowerCase(attachment.sourceType) === githubSource,
    ),
    toPullRequest,
  )

export { type AttachmentLike, pullRequests, type PullRequest }
