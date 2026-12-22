import { Array as Arr, Effect } from "effect"

import type { IssueId } from "@/domain/id"
import type { IssueRef } from "@/domain/issue-ref"
import type { RelationKind } from "@/domain/relation"
import type { LinearClientShape } from "@/linear/client"
import type {
  IssueRefsVariables,
  IssueRelationsVariables,
  IssueRelationsWithInverseVariables,
} from "@/linear/variables"
import type { IssueRelationChanges, ResolvedRelationTarget } from "@/tracker/write/model"

import { isUuid, issueId as asIssueId } from "@/domain/id"
import { parseRefOrFail } from "@/domain/issue-ref"
import { collectConnection, collectPages, pageSize } from "@/linear/connection"
import {
  InverseRelationsResponse,
  IssueRefsResponse,
  RelationsResponse,
  RelationsWithInverseResponse,
} from "@/linear/decode/relation"
import {
  inverseRelationsQuery,
  issueRefsQuery,
  relationsQuery,
  relationsWithInverseQuery,
} from "@/linear/documents/relation"
import { IssueRefNotFoundError } from "@/tracker/read/batch"

type RelationResolverDependencies = {
  readonly client: LinearClientShape
}

const relationGroups = (
  changes: IssueRelationChanges,
): readonly (readonly [RelationKind, readonly string[]])[] => [
  ["blocks", changes.blocks],
  ["blockedBy", changes.blockedBy],
  ["related", changes.related],
  ["duplicate", changes.duplicate],
]

const requireIssueId = (
  ids: ReadonlyMap<string, IssueId>,
  ref: string,
): Effect.Effect<IssueId, IssueRefNotFoundError> => {
  const id = ids.get(ref)
  if (id !== undefined) {
    return Effect.succeed(id)
  }
  return Effect.fail(
    new IssueRefNotFoundError({ refs: [ref], message: `No issue matches ${ref}.` }),
  )
}

const makeRelationResolvers = ({ client }: RelationResolverDependencies) => {
  const resolveIssueIds = Effect.fn("IssueWriter.resolveIssueIds")(function* resolveIssueIds(
    refs: readonly IssueRef[],
  ) {
    const ids = new Map<string, IssueId>()
    const unresolved: string[] = []
    for (const ref of refs) {
      if (isUuid(ref)) {
        ids.set(ref, asIssueId(ref))
      } else {
        unresolved.push(ref)
      }
    }
    if (unresolved.length > 0) {
      const nodes = yield* collectConnection((after) =>
        client
          .execute(
            issueRefsQuery,
            {
              filter: { id: { in: [...new Set(unresolved)] } },
              first: pageSize,
              after,
            } satisfies IssueRefsVariables,
            IssueRefsResponse,
          )
          .pipe(Effect.map((data) => data.issues)),
      )
      for (const node of nodes) {
        ids.set(node.id, node.id)
        ids.set(node.identifier, node.id)
      }
    }
    return ids
  })

  const resolveRelations = Effect.fn("IssueWriter.resolveRelations")(function* resolveRelations(
    ref: string,
    changes: IssueRelationChanges,
  ) {
    const source = yield* parseRefOrFail(ref)
    const entries = Arr.flatMap(relationGroups(changes), ([kind, targets]) =>
      Arr.map(targets, (target) => ({ kind, target })),
    )
    const parsed = yield* Effect.forEach(
      entries,
      (entry) =>
        parseRefOrFail(entry.target).pipe(Effect.map((target) => ({ ...entry, parsed: target }))),
      { concurrency: 1 },
    )
    const ids = yield* resolveIssueIds([source, ...Arr.map(parsed, (entry) => entry.parsed)])
    const sourceId = yield* requireIssueId(ids, source)
    const targets = yield* Effect.forEach(
      parsed,
      (entry) =>
        requireIssueId(ids, entry.parsed).pipe(
          Effect.map((targetId): ResolvedRelationTarget => ({
            kind: entry.kind,
            target: entry.target,
            targetId,
          })),
        ),
      { concurrency: 1 },
    )
    return { issueId: sourceId, targets }
  })

  const collectRelations = Effect.fn("IssueWriter.collectRelations")(function* collectRelations(
    issueId: IssueId,
  ) {
    const combined = yield* client.execute(
      relationsWithInverseQuery,
      { id: issueId, first: pageSize } satisfies IssueRelationsWithInverseVariables,
      RelationsWithInverseResponse,
    )
    const outgoing = yield* collectPages(combined.issue.relations, (after) =>
      client
        .execute(
          relationsQuery,
          { id: issueId, first: pageSize, after } satisfies IssueRelationsVariables,
          RelationsResponse,
        )
        .pipe(Effect.map((page) => page.issue.relations)),
    )
    const incoming = yield* collectPages(combined.issue.inverseRelations, (after) =>
      client
        .execute(
          inverseRelationsQuery,
          { id: issueId, first: pageSize, after } satisfies IssueRelationsVariables,
          InverseRelationsResponse,
        )
        .pipe(Effect.map((page) => page.issue.inverseRelations)),
    )
    return { incoming, outgoing }
  })

  return { collectRelations, resolveRelations }
}

export { makeRelationResolvers, type RelationResolverDependencies }
