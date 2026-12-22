import { Array as Arr, Option, Schema, String as Str } from "effect"

import { WorkflowStateId } from "@/domain/id"

const stateTypes = [
  "triage",
  "backlog",
  "unstarted",
  "started",
  "completed",
  "canceled",
  "duplicate",
] as const
type StateType = (typeof stateTypes)[number]

const StateTypeSchema = Schema.Literals(stateTypes)

const closedStateTypes: readonly StateType[] = ["completed", "canceled", "duplicate"]

const WorkflowState = Schema.Struct({
  name: Schema.String,
  type: StateTypeSchema,
})
type WorkflowState = typeof WorkflowState.Type

const WorkflowStateNode = Schema.Struct({
  id: WorkflowStateId,
  name: Schema.String,
  type: StateTypeSchema,
})
type WorkflowStateNode = typeof WorkflowStateNode.Type

const isClosedState = (type: StateType): boolean =>
  Arr.some(closedStateTypes, (closed) => closed === type)

const stateByName = (
  states: readonly WorkflowStateNode[],
  name: string,
): WorkflowStateNode | undefined =>
  Option.getOrUndefined(
    Arr.findFirst(states, (state) => Str.toLowerCase(state.name) === Str.toLowerCase(name)),
  )

const stateByType = (
  states: readonly WorkflowStateNode[],
  type: StateType,
): WorkflowStateNode | undefined =>
  Option.getOrUndefined(Arr.findFirst(states, (state) => state.type === type))

export {
  closedStateTypes,
  isClosedState,
  type StateType,
  stateByName,
  stateByType,
  StateTypeSchema,
  stateTypes,
  WorkflowState,
  WorkflowStateNode,
}
