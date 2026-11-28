import type { ApiLayerOptions } from "@test/fake-linear"
import type { MemorySeed } from "@test/fake-linear/gateway/model"
import type { Handler } from "@test/fake-linear/model"
import type { Stdio } from "effect"

import { commandRoot } from "@test/cli-root"
import { apiLayer } from "@test/fake-linear"
import { memoryApiLayer } from "@test/fake-linear/memory-layer"
import { recordingConsoleWithErrors } from "@test/recording-console"
import { Console, Effect, Layer, Option, Schema } from "effect"

import type { LinearGatewayShape } from "@/linear/gateway"

import { helpLayer } from "@/cli/help"
import { issueCommand } from "@/cli/issue"
import { commandGroups, createRoot } from "@/cli/registry"
import { runCli } from "@/cli/runner"

type CliOptions = Omit<ApiLayerOptions, "repositories" | "stdio"> & {
  readonly stdio?: Partial<Stdio.Stdio> | undefined
  readonly errors?: string[] | undefined
}

type MemoryCliOptions = CliOptions & {
  readonly gateway?: LinearGatewayShape
}

const cliLayer = (
  handler: Handler,
  args: readonly string[],
  lines: string[],
  repositories?: ApiLayerOptions["repositories"],
  options: CliOptions = {},
) => {
  const { stdio, errors, ...rest } = options
  const stdioOptions = {
    stdoutIsTerminal: Effect.succeed(true),
    ...stdio,
    args: Effect.succeed(args),
  }
  return Layer.mergeAll(
    apiLayer(handler, {
      ...rest,
      stdio: stdioOptions,
      ...(repositories === undefined ? {} : { repositories }),
    }),
    Layer.succeed(Console.Console, recordingConsoleWithErrors(lines, errors ?? lines)),
    helpLayer,
  )
}

const defaultRepositories: ApiLayerOptions["repositories"] = [{ key: process.cwd(), team: "RAT" }]

const memoryCliLayer = (
  seed: MemorySeed,
  args: readonly string[],
  lines: string[],
  repositories?: ApiLayerOptions["repositories"],
  options: MemoryCliOptions = {},
) => {
  const { stdio, errors, ...rest } = options
  const stdioOptions = {
    stdoutIsTerminal: Effect.succeed(true),
    ...stdio,
    args: Effect.succeed(args),
  }
  return Layer.mergeAll(
    memoryApiLayer(seed, {
      ...rest,
      stdio: stdioOptions,
      ...(repositories === undefined ? {} : { repositories }),
    }),
    Layer.succeed(Console.Console, recordingConsoleWithErrors(lines, errors ?? lines)),
    helpLayer,
  )
}

const runIssueMemory = (
  seed: MemorySeed,
  args: readonly string[],
  lines: string[],
  repositories: ApiLayerOptions["repositories"] = defaultRepositories,
  options: MemoryCliOptions = {},
) =>
  commandRoot(issueCommand).pipe(
    Effect.flatMap((root) => runCli("test", root)),
    Effect.provide(memoryCliLayer(seed, args, lines, repositories, options)),
    Effect.runPromise,
  )

const runRootMemory = (
  seed: MemorySeed,
  args: readonly string[],
  lines: string[],
  repositories: ApiLayerOptions["repositories"] = defaultRepositories,
  options: MemoryCliOptions = {},
) =>
  createRoot(commandGroups).pipe(
    Effect.flatMap((root) => runCli("test", root)),
    Effect.provide(memoryCliLayer(seed, args, lines, repositories, options)),
    Effect.runPromise,
  )

const lastJson = (lines: readonly string[]): unknown => JSON.parse(lines.at(-1) ?? "")

const lastJsonRecord = (lines: readonly string[]): Record<string, unknown> =>
  Option.getOrThrow(
    Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown))(lastJson(lines)),
  )

const runIssue = (
  handler: Handler,
  args: readonly string[],
  lines: string[],
  repositories: ApiLayerOptions["repositories"] = defaultRepositories,
  options: CliOptions = {},
) =>
  commandRoot(issueCommand).pipe(
    Effect.flatMap((root) => runCli("test", root)),
    Effect.provide(cliLayer(handler, args, lines, repositories, options)),
    Effect.runPromise,
  )

const runRoot = (
  handler: Handler,
  args: readonly string[],
  lines: string[],
  repositories: ApiLayerOptions["repositories"] = defaultRepositories,
  options: CliOptions = {},
) =>
  createRoot(commandGroups).pipe(
    Effect.flatMap((root) => runCli("test", root)),
    Effect.provide(cliLayer(handler, args, lines, repositories, options)),
    Effect.runPromise,
  )

export {
  cliLayer,
  lastJson,
  lastJsonRecord,
  memoryCliLayer,
  runIssue,
  runIssueMemory,
  runRoot,
  runRootMemory,
}
