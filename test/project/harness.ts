import type { Handler } from "@test/fake-linear/model"
import type { Terminal } from "effect"

import { commandRoot } from "@test/cli-root"
import { apiLayer } from "@test/fake-linear"
import { recordingConsole } from "@test/recording-console"
import { fakeTerminal } from "@test/terminal-harness"
import { Console, Effect, Layer } from "effect"

import { projectCommand } from "@/cli/registry"
import { runCli } from "@/cli/runner"
import { projectId } from "@/domain/id"

const tracker = {
  id: projectId("project-1"),
  name: "Tracker",
  progress: 0.5,
  status: { name: "Started" },
}

const cliLayer = (
  handler: Handler,
  args: readonly string[],
  lines: string[],
  input: readonly Terminal.UserInput[] = [],
  stdinIsTerminal = true,
) =>
  Layer.mergeAll(
    apiLayer(handler, {
      stdio: {
        args: Effect.succeed(args),
        stdinIsTerminal: Effect.succeed(stdinIsTerminal),
        stdoutIsTerminal: Effect.succeed(true),
      },
      terminal: fakeTerminal(input),
    }),
    Layer.succeed(Console.Console, recordingConsole(lines)),
  )

const runProject = (
  handler: Handler,
  args: readonly string[],
  lines: string[],
  input: readonly Terminal.UserInput[] = [],
  stdinIsTerminal = true,
) =>
  commandRoot(projectCommand).pipe(
    Effect.flatMap((root) => runCli("test", root)),
    Effect.provide(cliLayer(handler, args, lines, input, stdinIsTerminal)),
    Effect.runPromise,
  )

const lastJson = (lines: readonly string[]): unknown => JSON.parse(lines.at(-1) ?? "")

export { cliLayer, lastJson, runProject, tracker }
