import type { ApiLayerOptions } from "@test/fake-linear"
import type { Handler } from "@test/fake-linear/model"

import { commandRoot } from "@test/cli-root"
import { apiLayer } from "@test/fake-linear"
import { defaultViewer } from "@test/fake-linear/model"
import { recordingConsoleWithErrors } from "@test/recording-console"
import { Clock, Console, Effect, Layer } from "effect"
import path from "node:path"

import { statusCommand } from "@/cli/registry"
import { runCli } from "@/cli/runner"

const statusLayer = (
  handler: Handler,
  args: readonly string[],
  lines: string[],
  options: ApiLayerOptions = {},
  errors: string[] = lines,
) =>
  Layer.mergeAll(
    apiLayer(handler, {
      ...options,
      stdio: { args: Effect.succeed(args), stdoutIsTerminal: Effect.succeed(true) },
    }),
    Layer.succeed(Console.Console, recordingConsoleWithErrors(lines, errors)),
  )

const runStatus = (
  handler: Handler,
  args: readonly string[],
  lines: string[],
  options: ApiLayerOptions = {},
  errors: string[] = lines,
) =>
  commandRoot(statusCommand).pipe(
    Effect.flatMap((root) => runCli("test", root)),
    Effect.provide(statusLayer(handler, args, lines, options, errors)),
    Effect.runPromise,
  )

const lastJson = (lines: readonly string[]): unknown => JSON.parse(lines.at(-1) ?? "")

const now = (): Promise<number> => Effect.runPromise(Clock.currentTimeMillis)

const team = {
  id: "00000000-0000-0000-0000-000000000001",
  key: "RAT",
  name: "Rata",
  timezone: "America/Los_Angeles",
}

const statusViewer = {
  id: defaultViewer.id,
  name: defaultViewer.name,
  displayName: defaultViewer.displayName,
  email: defaultViewer.email,
  organization: defaultViewer.organization,
}

const profiles = [
  { name: "default", apiKey: "default-key", isDefault: true },
  { name: "work", apiKey: "work-key" },
]

const docsDirectory = path.join(process.cwd(), "docs", "agents")

const missingDocs = {
  tracker: {
    path: path.join(docsDirectory, "issue-tracker.md"),
    exists: false,
    healthy: null,
    warning: null,
  },
  triage: {
    path: path.join(docsDirectory, "triage-labels.md"),
    exists: false,
    healthy: null,
    warning: null,
  },
}

export {
  docsDirectory,
  lastJson,
  missingDocs,
  now,
  profiles,
  runStatus,
  statusLayer,
  statusViewer,
  team,
}
