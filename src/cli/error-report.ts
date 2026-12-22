import { Array as Arr, Predicate, Record as Rec, Schema } from "effect"

import type { CodedError, ErrorCode } from "@/domain/error"

import { CodedError as CodedErrorSchema, TrackerError } from "@/domain/error"

const debugHint = "Run with RATA_DEBUG=1 for details."
const authHint = "Run `rata admin auth login --with-token`."

const messageOf = (error: unknown): string => {
  const message = Predicate.isObject(error) ? error.message : undefined
  return Predicate.isString(message) ? message : "Unexpected error."
}

const stringField = (error: unknown, key: string): string | null => {
  const value = Predicate.isObject(error) ? error[key] : undefined
  return Predicate.isString(value) ? value : null
}

const stringArrayField = (error: unknown, key: string): readonly string[] | null => {
  const value = Predicate.isObject(error) ? error[key] : undefined
  return Arr.isArray(value) && Arr.every(value, Predicate.isString) ? value : null
}

const numberArrayField = (error: unknown, key: string): readonly number[] | null => {
  const value = Predicate.isObject(error) ? error[key] : undefined
  return Arr.isArray(value) && Arr.every(value, Predicate.isNumber) ? value : null
}

const availableHeadingsHint = (error: unknown): string => {
  const headings = stringArrayField(error, "available") ?? []
  return headings.length === 0
    ? "The issue body has no headings."
    : `Available headings: ${Arr.join(
        Arr.map(headings, (heading) => `"${heading}"`),
        ", ",
      )}.`
}

const filterSubjects = {
  state: { subject: "states", command: "rata admin team show --format json" },
  label: { subject: "labels", command: "rata admin label list" },
  project: { subject: "projects", command: "rata admin project list" },
} as const

type FilterName = keyof typeof filterSubjects

const isFilterName = (value: unknown): value is FilterName =>
  Predicate.isString(value) && Arr.some(Rec.keys(filterSubjects), (key) => key === value)

const filterNameHint = (error: unknown): string => {
  const valid = stringArrayField(error, "valid") ?? []
  const filter = Predicate.isObject(error) ? error.filter : undefined
  const subject = isFilterName(filter) ? filterSubjects[filter] : undefined
  const label = subject?.subject ?? "values"
  const command = subject?.command ?? "rata admin team show --format json"
  return valid.length === 0
    ? `Run \`${command}\` to see the ${label}.`
    : `Valid ${label}: ${Arr.join(valid, ", ")}.`
}

const conflictHint = (error: unknown): string | null => {
  const current = stringField(error, "current")
  return current === null
    ? null
    : `The current updatedAt is ${current}. Re-read the issue and retry.`
}

const sectionBatchHint = (error: unknown): string =>
  (Predicate.isObject(error) ? error.reason : undefined) === "overlap"
    ? "Edit only one of the overlapping sections."
    : availableHeadingsHint(error)

const labelExistsHint = (error: unknown): string => {
  const existing = stringField(error, "existingName") ?? messageOf(error)
  return `Labels resolve case-insensitively; use \`${existing}\`, or pass \`--if-not-exists\`.`
}

const linearAuthHint = (error: CodedError): string =>
  error.code === "forbidden" ? "Ask a workspace admin for access." : authHint

const linearGraphQLHint = (error: CodedError): string =>
  error.code === "conflict"
    ? "Use the existing object, or choose another name."
    : error.code === "not_found"
      ? "Check the reference and retry."
      : debugHint

type HintBuilder = (error: CodedError) => string | null

const staticHint =
  (value: string): HintBuilder =>
  () =>
    value

const hintBuilders: Readonly<Record<string, HintBuilder>> = {
  AssigneeInputError: staticHint(
    "Use `me`, `none`, or a user UUID. Run `rata admin team show --format json` to see the members.",
  ),
  AssigneeNotFoundError: staticHint("Run `rata admin team show --format json` to see the members."),
  AuthStoreError: staticHint(authHint),
  ConflictError: conflictHint,
  ContextCacheError: staticHint(debugHint),
  DatabaseError: staticHint(debugHint),
  FieldSelectionError: (error) => stringField(error, "hint"),
  FilterNameNotFoundError: filterNameHint,
  IssueRefNotFoundError: staticHint("Check the reference and retry."),
  LabelCreateError: staticHint("Check the label name, or pass `--if-not-exists`."),
  LabelExistsError: labelExistsHint,
  LabelUpdateError: staticHint("Check the label name, or pass `--if-not-exists`."),
  LinearAuthError: linearAuthHint,
  LinearGraphQLError: linearGraphQLHint,
  LinearInternalError: staticHint(debugHint),
  LinearNetworkError: staticHint("Check the connection and retry."),
  LinearRateLimitError: staticHint("Retry later."),
  PromptRequiredError: staticHint("Pass --yes to skip the prompt."),
  RepoConfigError: (error) =>
    error.code === "conflict" ? "Re-read the repository link and retry." : debugHint,
  SectionAmbiguousError: staticHint("Rename one heading, or quote a heading that appears once."),
  SectionBatchError: sectionBatchHint,
  SectionNotFoundError: availableHeadingsHint,
  TeamNotFoundError: staticHint(
    "A team key and an issue identifier prefix can differ after a rename. Run `rata admin team list` to see the team keys, then run `rata admin link --team <key>` to repair the link.",
  ),
}

const hintOf = (error: CodedError): string | null => {
  const build = Rec.has(hintBuilders, error._tag) ? hintBuilders[error._tag] : undefined
  return build === undefined ? null : build(error)
}

const detailsOf = (error: CodedError): Readonly<Record<string, unknown>> | undefined => {
  if (error._tag === "SectionBatchError") {
    const lines = numberArrayField(error, "lines") ?? []
    return lines.length === 0 ? undefined : { lines }
  }
  if (error._tag === "FieldSelectionError") {
    const path = stringField(error, "path")
    const validPaths = stringArrayField(error, "validPaths")
    return path === null || validPaths === null ? undefined : { path, validPaths }
  }
  return undefined
}

const report = (
  error: CodedError,
  hint: string | null,
  details?: Readonly<Record<string, unknown>>,
): TrackerError => {
  const source: unknown = error
  const retryAfter = Predicate.isObject(source) ? source.retryAfterSeconds : undefined
  return new TrackerError({
    code: error.code,
    message: messageOf(error),
    hint,
    ...(typeof retryAfter === "number" ? { retryAfterSeconds: retryAfter } : null),
    ...(details === undefined ? null : { details }),
    cause: error,
  })
}

const untrustedReport = (error: unknown): TrackerError => {
  const base = {
    code: "internal" as const,
    message: messageOf(error),
    hint: debugHint,
  }
  return error === undefined ? new TrackerError(base) : new TrackerError({ ...base, cause: error })
}

const toTrackerError = (error: unknown): TrackerError => {
  if (Schema.is(TrackerError)(error)) {
    return error
  }
  if (Schema.is(CodedErrorSchema)(error)) {
    return report(error, hintOf(error), detailsOf(error))
  }
  return untrustedReport(error)
}

type PublicError = {
  readonly code: string
  readonly message: string
  readonly hint: string | null
}

type ResultLineSource = {
  readonly status: string
  readonly dryRun: boolean
  readonly changed: readonly string[]
  readonly failed?:
    | {
        readonly action: string
        readonly target: string
      }
    | undefined
}

const errorReportOf = (cause: unknown): TrackerError | undefined =>
  cause === undefined ? undefined : toTrackerError(cause)

const publicError = (trackerError: TrackerError | undefined): PublicError | undefined =>
  trackerError === undefined
    ? undefined
    : { code: trackerError.code, message: trackerError.message, hint: trackerError.hint }

const resultLines = (
  result: ResultLineSource,
  trackerError: TrackerError | undefined,
  warning: string | null = null,
): readonly string[] => [
  `result: ${result.status}${result.dryRun ? " (dry run)" : ""}`,
  `changed: ${result.changed.length === 0 ? "none" : Arr.join(result.changed, ", ")}`,
  ...(warning === null ? [] : [`warning: ${warning}`]),
  ...(result.failed === undefined || trackerError === undefined
    ? []
    : [
        `failed: ${result.failed.action} ${result.failed.target}: ${trackerError.code}: ${trackerError.message}`,
      ]),
]

const exitCodes: Record<ErrorCode, number> = {
  usage: 2,
  validation: 2,
  not_linked: 2,
  ambiguous: 2,
  not_found: 3,
  conflict: 4,
  auth: 5,
  forbidden: 5,
  rate_limited: 6,
  network: 6,
  internal: 1,
}

const exitCodeOf = (code: ErrorCode): number => exitCodes[code]

export { errorReportOf, exitCodeOf, publicError, type PublicError, resultLines, toTrackerError }
