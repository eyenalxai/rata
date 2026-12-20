import { Schema } from "effect"

import { TeamId } from "@/domain/id"
import { PrioritySchema } from "@/domain/priority"

const RepoConfig = Schema.Struct({
  team: Schema.optional(Schema.String),
  teamId: Schema.optional(TeamId),
  project: Schema.optional(Schema.String),
  workspace: Schema.optional(Schema.String),
  defaultAssignee: Schema.optional(Schema.String),
  defaultLabels: Schema.optional(Schema.Array(Schema.String)),
  defaultPriority: Schema.optional(PrioritySchema),
})

type RepoConfig = typeof RepoConfig.Type

type LinkExpectation = {
  readonly team: string | null
  readonly teamId: TeamId | null
  readonly workspace: string | null
}

const linkExpectationOf = (config: RepoConfig): LinkExpectation => ({
  team: config.team ?? null,
  teamId: config.teamId ?? null,
  workspace: config.workspace ?? null,
})

export { type LinkExpectation, linkExpectationOf, RepoConfig }
