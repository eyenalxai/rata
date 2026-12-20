import { Array as Arr, Schema } from "effect"

const relationTypes = ["blocks", "duplicate", "related", "similar"] as const
type RelationType = (typeof relationTypes)[number]

const RelationTypeSchema = Schema.Literals(relationTypes)

const relationKinds = ["blocks", "blockedBy", "related", "duplicate"] as const
type RelationKind = (typeof relationKinds)[number]

type RelationKindInfo = {
  readonly label: string
  readonly type: RelationType
  readonly inverse: boolean
}

const relationKindInfo: Readonly<Record<RelationKind, RelationKindInfo>> = {
  blocks: { label: "blocks", type: "blocks", inverse: false },
  blockedBy: { label: "blocked by", type: "blocks", inverse: true },
  related: { label: "related to", type: "related", inverse: false },
  duplicate: { label: "duplicates", type: "duplicate", inverse: false },
}

type OutgoingRelation<A> = {
  readonly type: RelationType
  readonly relatedIssue: A
}

type IncomingRelation<A> = {
  readonly type: RelationType
  readonly issue: A
}

type RelationTargets<A> = {
  readonly blocks: readonly A[]
  readonly blockedBy: readonly A[]
  readonly duplicates: readonly A[]
  readonly duplicatedBy: readonly A[]
  readonly related: readonly A[]
  readonly similar: readonly A[]
}

const relationTargets = <A>(
  outgoing: readonly OutgoingRelation<A>[],
  incoming: readonly IncomingRelation<A>[],
): RelationTargets<A> => ({
  blocks: Arr.map(
    Arr.filter(outgoing, (relation) => relation.type === "blocks"),
    (relation) => relation.relatedIssue,
  ),
  blockedBy: Arr.map(
    Arr.filter(incoming, (relation) => relation.type === "blocks"),
    (relation) => relation.issue,
  ),
  duplicates: Arr.map(
    Arr.filter(outgoing, (relation) => relation.type === "duplicate"),
    (relation) => relation.relatedIssue,
  ),
  duplicatedBy: Arr.map(
    Arr.filter(incoming, (relation) => relation.type === "duplicate"),
    (relation) => relation.issue,
  ),
  related: [
    ...Arr.map(
      Arr.filter(outgoing, (relation) => relation.type === "related"),
      (relation) => relation.relatedIssue,
    ),
    ...Arr.map(
      Arr.filter(incoming, (relation) => relation.type === "related"),
      (relation) => relation.issue,
    ),
  ],
  similar: [
    ...Arr.map(
      Arr.filter(outgoing, (relation) => relation.type === "similar"),
      (relation) => relation.relatedIssue,
    ),
    ...Arr.map(
      Arr.filter(incoming, (relation) => relation.type === "similar"),
      (relation) => relation.issue,
    ),
  ],
})

export {
  type IncomingRelation,
  type OutgoingRelation,
  type RelationKind,
  type RelationKindInfo,
  relationKindInfo,
  type RelationTargets,
  relationTargets,
  type RelationType,
  RelationTypeSchema,
}
