import type { Stdio, Terminal as TerminalType } from "effect"

import {
  ConfigProvider,
  Effect,
  FileSystem,
  Layer,
  Path,
  Stdio as StdioModule,
  Terminal,
} from "effect"
import { ChildProcessSpawner } from "effect/process"

const terminal = Terminal.make({
  columns: Effect.succeed(80),
  rows: Effect.succeed(24),
  readInput: Effect.die("unused-terminal-input"),
  readLine: Effect.die("unused-terminal-line"),
  display: () => Effect.void,
})

const platformLayer = (
  files: Map<string, string> = new Map<string, string>(),
  stdio: Partial<Stdio.Stdio> = {},
  input: TerminalType.Terminal = terminal,
) =>
  Layer.mergeAll(
    FileSystem.layerNoop({
      exists: (file) => Effect.succeed(files.has(file)),
      readFileString: (file) => Effect.succeed(files.get(file) ?? ""),
      writeFileString: (file, data) => {
        files.set(file, data)
        return Effect.void
      },
      makeDirectory: () => Effect.void,
    }),
    Path.layer,
    StdioModule.layerTest(stdio),
    Layer.succeed(Terminal.Terminal, input),
    Layer.succeed(
      ChildProcessSpawner.ChildProcessSpawner,
      ChildProcessSpawner.make(() => Effect.die("unused-child-process")),
    ),
  )

const configLayer = (env: Readonly<Record<string, string>>) =>
  ConfigProvider.layer(ConfigProvider.fromEnvRecord(env))

export { configLayer, platformLayer }
