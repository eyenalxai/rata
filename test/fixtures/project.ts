import type { Handler } from "@test/fake-linear/model"
import type { Terminal } from "effect"

import { runTest } from "@test/app"
import { lastJson, rootProgram } from "@test/cli-harness"
import { fakeTerminal } from "@test/terminal-harness"
import { Effect } from "effect"

import { projectCommand } from "@/cli/registry"
import { projectId } from "@/domain/id"

const tracker = {
  id: projectId("project-1"),
  name: "Tracker",
  progress: 0.5,
  status: { name: "Started" },
}

const runProject = (
  handler: Handler,
  args: readonly string[],
  lines: string[],
  input: readonly Terminal.UserInput[] = [],
  stdinIsTerminal = true,
) =>
  runTest(
    {
      http: handler,
      stdio: {
        args: Effect.succeed(args),
        stdinIsTerminal: Effect.succeed(stdinIsTerminal),
        stdoutIsTerminal: Effect.succeed(true),
      },
      terminal: fakeTerminal(input),
    },
    rootProgram(projectCommand),
    { lines },
  )

export { lastJson, runProject, tracker }
