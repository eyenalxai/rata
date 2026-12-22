import { Schema } from "effect"

import { JsonObject } from "@/domain/json"

const writeActionNames = [
  "update-fields",
  "update-sections",
  "add-label",
  "remove-label",
  "section-replace",
  "section-append",
  "comment-create",
  "relation-add",
  "relation-remove",
  "pr-attach",
  "create",
  "reuse",
  "link",
  "config-set",
  "config-unset",
] as const
type WriteActionName = (typeof writeActionNames)[number]

const WriteActionNameSchema = Schema.Literals(writeActionNames)

const planStatuses = ["updated", "skipped"] as const
type PlanStatus = (typeof planStatuses)[number]

const PlanStatusSchema = Schema.Literals(planStatuses)

const WriteAction = Schema.Struct({
  action: WriteActionNameSchema,
  target: Schema.String,
  status: PlanStatusSchema,
  changes: JsonObject,
})
type WriteAction = typeof WriteAction.Type

export { type PlanStatus, WriteAction, type WriteActionName }
