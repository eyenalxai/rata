import { Array as Arr } from "effect"

import type { IssueSummary } from "@/tracker/model"

const formatIssueLine = (issue: IssueSummary): string => {
  const assignee = issue.assignee?.name ?? "unassigned"
  const labels =
    Arr.join(
      Arr.map(issue.labels, (label) => label.name),
      ",",
    ) || "-"
  const priorityColumns = issue.priority === "none" ? [] : [issue.priority]
  return Arr.join(
    [issue.identifier, `[${issue.state.name}]`, ...priorityColumns, assignee, labels, issue.title],
    "  ",
  )
}

export { formatIssueLine }
