import type { TestAppOptions, TestAppServices } from "@test/app"
import type { Handler } from "@test/fake-linear/model"
import type { RepositorySeed } from "@test/fixtures/database"
import type { Stdio } from "effect"
import type { Command as CliCommand } from "effect/cli"

import { runTest } from "@test/app"
import { makeMemoryGateway } from "@test/fake-linear/gateway/memory"
import { Effect, Option, Predicate, Schema } from "effect"

import type { CliExit, Root } from "@/cli/spec"
import type { Surface, SurfaceError } from "@/cli/surface"
import type { LinearGatewayShape } from "@/linear/gateway"

import { issueCommand } from "@/cli/issue"
import { commandGroups, createRoot } from "@/cli/registry"
import { runCli } from "@/cli/runner"

type CliOptions = Omit<TestAppOptions, "gateway" | "repositories" | "stdio"> & {
  readonly stdio?: Partial<Stdio.Stdio> | undefined
  readonly errors?: string[] | undefined
}

type MemoryCliOptions = CliOptions & {
  readonly gateway?: LinearGatewayShape | undefined
}

const defaultRepositories: readonly RepositorySeed[] = [
  { key: process.cwd(), team: "RAT", teamId: "00000000-0000-0000-0000-000000000001" },
]

const commandRoot = <Name extends string, Input, ContextInput, E, R>(
  command: CliCommand.Command<Name, Input, ContextInput, E, R>,
  commands: readonly CliCommand.Command.Any[] = commandGroups,
): Effect.Effect<Root<Name, Input, ContextInput, E, R>, SurfaceError> =>
  Effect.map(createRoot(commands), ({ surface }) => ({ command, surface }))

const rootSurface = (): Promise<Surface> =>
  Effect.runPromise(Effect.map(createRoot(commandGroups), ({ surface }) => surface))

const rootProgram = <Name extends string, Input, ContextInput, E, R>(
  command: CliCommand.Command<Name, Input, ContextInput, E, R>,
  commands: readonly CliCommand.Command.Any[] = commandGroups,
) => commandRoot(command, commands).pipe(Effect.flatMap((root) => runCli("test", root)))

const runProgram = <A, E>(
  program: Effect.Effect<A, E, TestAppServices>,
  args: readonly string[],
  lines: string[],
  options: TestAppOptions & { readonly errors?: string[] | undefined },
  errors?: string[],
) => {
  const { errors: _errors, ...appOptions } = options
  const output = { lines, ...(errors === undefined ? null : { errors }) }
  const stdio = {
    stdoutIsTerminal: Effect.succeed(true),
    ...appOptions.stdio,
    args: Effect.succeed(args),
  }
  return runTest({ ...appOptions, stdio }, program, output)
}

const runCommand = (
  program: Effect.Effect<CliExit, SurfaceError, TestAppServices>,
  args: readonly string[],
  lines: string[],
  repositories: readonly RepositorySeed[] = defaultRepositories,
  options: CliOptions = {},
) => {
  const { errors, ...rest } = options
  return runProgram(program, args, lines, { ...rest, repositories }, errors)
}

const runRoot = (
  handler: Handler,
  args: readonly string[],
  lines: string[],
  repositories: readonly RepositorySeed[] = defaultRepositories,
  options: CliOptions = {},
) => {
  const { errors, ...rest } = options
  return runProgram(
    createRoot(commandGroups).pipe(Effect.flatMap((root) => runCli("test", root))),
    args,
    lines,
    { ...rest, http: handler, repositories },
    errors,
  )
}

const runIssue = (
  handler: Handler,
  args: readonly string[],
  lines: string[],
  repositories: readonly RepositorySeed[] = defaultRepositories,
  options: CliOptions = {},
) => {
  const { errors, ...rest } = options
  return runProgram(
    rootProgram(issueCommand),
    args,
    lines,
    { ...rest, http: handler, repositories },
    errors,
  )
}

const runRootMemory = (
  seed: Parameters<typeof makeMemoryGateway>[0],
  args: readonly string[],
  lines: string[],
  repositories: readonly RepositorySeed[] = defaultRepositories,
  options: MemoryCliOptions = {},
) => {
  const { errors, gateway, ...rest } = options
  return runProgram(
    createRoot(commandGroups).pipe(Effect.flatMap((root) => runCli("test", root))),
    args,
    lines,
    { ...rest, gateway: gateway ?? makeMemoryGateway(seed), repositories },
    errors,
  )
}

const runIssueMemory = (
  seed: Parameters<typeof makeMemoryGateway>[0],
  args: readonly string[],
  lines: string[],
  repositories: readonly RepositorySeed[] = defaultRepositories,
  options: MemoryCliOptions = {},
) => {
  const { errors, gateway, ...rest } = options
  return runProgram(
    rootProgram(issueCommand),
    args,
    lines,
    { ...rest, gateway: gateway ?? makeMemoryGateway(seed), repositories },
    errors,
  )
}

const lastJson = (lines: readonly string[]): object => {
  const value: unknown = JSON.parse(lines.at(-1) ?? "")
  if (!Predicate.isObject(value)) {
    throw new TypeError("Expected the last output line to be a JSON object.")
  }
  return value
}

const lastJsonRecord = (lines: readonly string[]): Record<string, unknown> =>
  Option.getOrThrow(
    Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown))(lastJson(lines)),
  )

export {
  lastJson,
  lastJsonRecord,
  rootProgram,
  rootSurface,
  runCommand,
  runIssue,
  runIssueMemory,
  runRoot,
  runRootMemory,
  type CliOptions,
  type MemoryCliOptions,
}
