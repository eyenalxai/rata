import type { TeamId } from "@/domain/id"
import type { IssueFilter, IssueFilterPart } from "@/linear/input"

import { isUuid } from "@/domain/id"

const teamIdFilter = (teamId: TeamId): IssueFilterPart => ({
  team: { id: { eq: teamId } },
})

const projectFilter = (value: string): IssueFilterPart =>
  isUuid(value)
    ? { project: { id: { eq: value } } }
    : { project: { name: { eqIgnoreCase: value } } }

const textFilter = (value: string): IssueFilterPart => ({
  or: [{ title: { containsIgnoreCase: value } }, { description: { containsIgnoreCase: value } }],
})

const composeFilter = (parts: readonly IssueFilterPart[]): IssueFilter | undefined => {
  if (parts.length === 0) {
    return undefined
  }
  if (parts.length === 1) {
    return parts[0]
  }
  return { and: parts }
}

export { composeFilter, projectFilter, teamIdFilter, textFilter }
