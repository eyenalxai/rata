import type { Command as CliCommand } from "effect/cli"

import { Effect } from "effect"

import type { Root } from "@/cli/spec"
import type { Surface, SurfaceError } from "@/cli/surface"

import { commandGroups, createRoot } from "@/cli/registry"

const commandRoot = <Name extends string, Input, ContextInput, E, R>(
  command: CliCommand.Command<Name, Input, ContextInput, E, R>,
  commands: readonly CliCommand.Command.Any[] = commandGroups,
): Effect.Effect<Root<Name, Input, ContextInput, E, R>, SurfaceError> =>
  Effect.map(createRoot(commands), ({ surface }) => ({ command, surface }))

const rootSurface = (): Promise<Surface> =>
  Effect.runPromise(Effect.map(createRoot(commandGroups), ({ surface }) => surface))

export { commandRoot, rootSurface }
