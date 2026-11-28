import { describe, expect, test } from "bun:test"

import type { WorkflowStateNode } from "@/domain/workflow-state"

import { workflowStateId } from "@/domain/id"
import { stateByName, stateByType } from "@/domain/workflow-state"

const states: readonly WorkflowStateNode[] = [
  { id: workflowStateId("s1"), name: "Todo", type: "unstarted" },
  { id: workflowStateId("s2"), name: "Done", type: "completed" },
]

describe("workflow state", () => {
  test("finds a state by name and by type", () => {
    expect(String(stateByName(states, "done")?.id)).toBe("s2")
    expect(stateByType(states, "unstarted")?.name).toBe("Todo")
    expect(stateByName(states, "missing")).toBeUndefined()
  })
})
