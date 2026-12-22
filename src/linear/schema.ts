import type { Schema } from "effect"

import type { JsonObject } from "@/domain/json"

type ClientSchema = Schema.Constraint & { readonly DecodingServices: never }

type GraphQLVariables = JsonObject

export { type ClientSchema, type GraphQLVariables }
