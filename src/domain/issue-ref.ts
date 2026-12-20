import { Array as Arr, Effect, Result, Schema, SchemaGetter, String as Str } from "effect"

import { canonicalUuid, uuidPattern } from "@/domain/id"

const identifierPattern = /^[A-Z][A-Z0-9]*-\d+$/u

const IssueIdentifier = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(identifierPattern, {
      message: "Expected an issue identifier like RAT-42",
    }),
  ),
  Schema.brand("IssueIdentifier"),
)
type IssueIdentifier = typeof IssueIdentifier.Type

const IssueUuid = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(uuidPattern, {
      message: "Expected an issue UUID",
    }),
  ),
  Schema.decode({
    decode: SchemaGetter.transform(canonicalUuid),
    encode: SchemaGetter.passthrough(),
  }),
)

const IssueRef = Schema.Union([IssueIdentifier, IssueUuid]).pipe(Schema.brand("IssueRef"))
type IssueRef = typeof IssueRef.Type

class InvalidIssueRef extends Schema.TaggedError<
  InvalidIssueRef,
  { readonly brand: unique symbol }
>()("InvalidIssueRef", {
  code: Schema.tag("validation"),
  input: Schema.String,
  message: Schema.String,
}) {}

const decodeIssueRef = Schema.decodeUnknownResult(IssueRef)

const isLinearUrl = (hostname: string): boolean =>
  hostname === "linear.app" || Str.endsWith(".linear.app")(hostname)

const fromLinearUrl = (value: string): string | undefined => {
  if (!Str.startsWith("http://")(value) && !Str.startsWith("https://")(value)) {
    return undefined
  }

  const url = URL.parse(value)
  if (url === null || !isLinearUrl(url.hostname)) {
    return undefined
  }

  const segments = Arr.filter(Str.split("/")(url.pathname), (segment) => segment.length > 0)
  const issueIndex = segments.indexOf("issue")
  if (issueIndex === -1) {
    return undefined
  }

  return segments[issueIndex + 1]
}

const invalidRef = (input: string): InvalidIssueRef =>
  new InvalidIssueRef({
    input,
    message:
      "Expected a Linear issue reference: an identifier like RAT-42, a UUID, or a linear.app issue URL.",
  })

const parseIssueRef = (input: string): Result.Result<IssueRef, InvalidIssueRef> => {
  const trimmed = Str.trim(input)
  const candidate = fromLinearUrl(trimmed) ?? trimmed

  const decode = (value: string): Result.Result<IssueRef, InvalidIssueRef> =>
    Result.mapError(decodeIssueRef(value), () => invalidRef(input))

  return Result.orElse(decode(candidate), () => decode(Str.toUpperCase(candidate)))
}

const parseRefOrFail = (input: string): Effect.Effect<IssueRef, InvalidIssueRef> =>
  Effect.fromResult(parseIssueRef(input))

export { InvalidIssueRef, IssueIdentifier, IssueRef, parseIssueRef, parseRefOrFail }
