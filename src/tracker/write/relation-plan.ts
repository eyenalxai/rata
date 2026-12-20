import { Array as Arr } from "effect"

import type { IssueId, RelationId } from "@/domain/id"
import type { RelationKind } from "@/domain/relation"
import type { IssueInverseRelation, IssueRelation } from "@/linear/decode/issue"
import type { ResolvedRelationTarget, WriteStatus } from "@/tracker/write/model"

type PlannedRelationUnlink = {
  readonly kind: RelationKind
  readonly target: string
  readonly relationIds: readonly RelationId[]
  readonly status: WriteStatus
}

const matchingRelationIds = (
  kind: RelationKind,
  targetId: IssueId,
  outgoing: readonly IssueRelation[],
  incoming: readonly IssueInverseRelation[],
): readonly RelationId[] => {
  if (kind === "blockedBy") {
    return Arr.map(
      Arr.filter(
        incoming,
        (relation) => relation.type === "blocks" && relation.issue.id === targetId,
      ),
      (relation) => relation.id,
    )
  }
  if (kind === "related") {
    return [
      ...Arr.map(
        Arr.filter(
          outgoing,
          (relation) => relation.type === "related" && relation.relatedIssue.id === targetId,
        ),
        (relation) => relation.id,
      ),
      ...Arr.map(
        Arr.filter(
          incoming,
          (relation) => relation.type === "related" && relation.issue.id === targetId,
        ),
        (relation) => relation.id,
      ),
    ]
  }
  if (kind === "duplicate") {
    return Arr.map(
      Arr.filter(
        outgoing,
        (relation) => relation.type === "duplicate" && relation.relatedIssue.id === targetId,
      ),
      (relation) => relation.id,
    )
  }
  return Arr.map(
    Arr.filter(
      outgoing,
      (relation) => relation.type === "blocks" && relation.relatedIssue.id === targetId,
    ),
    (relation) => relation.id,
  )
}

const planRelationUnlinks = (
  targets: readonly ResolvedRelationTarget[],
  outgoing: readonly IssueRelation[],
  incoming: readonly IssueInverseRelation[],
): readonly PlannedRelationUnlink[] =>
  Arr.map(targets, (entry) => {
    const relationIds = matchingRelationIds(entry.kind, entry.targetId, outgoing, incoming)
    return {
      kind: entry.kind,
      target: entry.target,
      relationIds,
      status: relationIds.length === 0 ? "skipped" : "updated",
    }
  })

export { matchingRelationIds, type PlannedRelationUnlink, planRelationUnlinks }
