import { Array as Arr, Schema } from "effect"

const JsonValue = Schema.Json
type JsonValue = typeof JsonValue.Type

const JsonObject = Schema.JsonObject
type JsonObject = typeof JsonObject.Type

const isJsonValue = (value: unknown): value is JsonValue => Schema.is(JsonValue)(value)

const isJsonArray = (value: unknown): value is readonly JsonValue[] =>
  Arr.isArray(value) && Arr.every(value, isJsonValue)

const isJsonObject = (value: unknown): value is JsonObject => Schema.is(JsonObject)(value)

export { isJsonArray, isJsonObject, isJsonValue, JsonObject, JsonValue }
