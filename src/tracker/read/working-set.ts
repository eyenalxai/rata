import { Array as Arr, Order } from "effect"

import type { IssueChild, IssueComment } from "@/linear/decode/issue"
import type {
  IssueFullWorkingNode,
  IssueWorkingChildFullNode,
  IssueWorkingChildNode,
  IssueWorkingNode,
} from "@/linear/decode/issue/working-set"
import type {
  IssueSummary,
  IssueWorkingChild,
  IssueWorkingChildFull,
  IssueWorkingSet,
  IssueWorkingSetFull,
} from "@/tracker/model"

import { parseBody, publicSection } from "@/domain/body/section/model"
import { pullRequests } from "@/domain/pr"
import { relationTargets } from "@/domain/relation"
import { isClosedState } from "@/domain/workflow-state"
import { byPriority, isBlocked, summaryFieldsOf, toBlockers } from "@/tracker/model"

type WorkingNode = IssueWorkingNode | IssueFullWorkingNode

const inverseBlockersOf = (node: {
  readonly inverseRelations: IssueWorkingNode["inverseRelations"]
}) => toBlockers(relationTargets<IssueChild>([], node.inverseRelations.nodes))

const leanChild = (node: IssueWorkingChildNode): IssueWorkingChild => {
  const blockedBy = inverseBlockersOf(node)
  return {
    id: node.id,
    identifier: node.identifier,
    title: node.title,
    state: node.state,
    priority: node.priority,
    assignee: node.assignee,
    blocked: isBlocked(blockedBy),
    blockedBy,
  }
}

const fullChild = (node: IssueWorkingChildFullNode): IssueWorkingChildFull => {
  const blockedBy = inverseBlockersOf(node)
  return {
    ...summaryFieldsOf(node),
    blocked: isBlocked(blockedBy),
    blockedBy,
  }
}

const frontierOf = <Child extends IssueWorkingChild>(
  children: readonly Child[],
): readonly Child[] =>
  Arr.filter(
    children,
    (child) => !isClosedState(child.state.type) && !child.blocked && child.assignee === null,
  )

const sortedChildren = <
  Child extends { readonly priority: IssueSummary["priority"]; readonly createdAt: string },
>(
  children: readonly Child[],
): readonly Child[] =>
  Arr.sort(
    children,
    Order.make((left: Child, right: Child): -1 | 0 | 1 => {
      const order = byPriority(left, right)
      return order < 0 ? -1 : order > 0 ? 1 : 0
    }),
  )

const commentsOf = (node: WorkingNode): readonly IssueComment[] | null =>
  node.comments === undefined
    ? null
    : Arr.sort(
        node.comments.nodes,
        Order.make((left: IssueComment, right: IssueComment): -1 | 0 | 1 =>
          left.createdAt < right.createdAt ? -1 : left.createdAt > right.createdAt ? 1 : 0,
        ),
      )

const workingBase = (node: WorkingNode) => {
  const blockedBy = inverseBlockersOf(node)
  const description = node.description
  return {
    ...summaryFieldsOf(node),
    description,
    sections: description === null ? [] : Arr.map(parseBody(description).sections, publicSection),
    blocked: isBlocked(blockedBy),
    blockedBy,
    prs: pullRequests(node.attachments.nodes),
  }
}

const toWorkingSet = (node: IssueWorkingNode, comments: boolean): IssueWorkingSet => {
  const children = Arr.map(sortedChildren(node.children.nodes), leanChild)
  const frontier = frontierOf(children)
  return {
    ...workingBase(node),
    children,
    frontier,
    nextChild: frontier[0] ?? null,
    comments: comments ? commentsOf(node) : null,
  }
}

const toFullWorkingSet = (node: IssueFullWorkingNode, comments: boolean): IssueWorkingSetFull => {
  const children = Arr.map(sortedChildren(node.children.nodes), fullChild)
  const frontier = frontierOf(children)
  return {
    ...workingBase(node),
    children,
    frontier,
    nextChild: frontier[0] ?? null,
    comments: comments ? commentsOf(node) : null,
    relations: relationTargets<IssueChild>(node.relations.nodes, node.inverseRelations.nodes),
  }
}

export { toFullWorkingSet, toWorkingSet }
