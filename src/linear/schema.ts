import type { Schema } from "effect"

type ClientSchema = Schema.Constraint & { readonly DecodingServices: never }

export { type ClientSchema }
