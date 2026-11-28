import type { CliOptions } from "@test/cli-harness"
import type { Handler } from "@test/fake-linear/model"
import type { RepositorySeed } from "@test/fixtures/database"

import { rootProgram, runCommand } from "@test/cli-harness"
import { defaultViewer } from "@test/fake-linear/model"
import { Clock, Effect } from "effect"
import path from "node:path"

import { statusCommand } from "@/cli/registry"

type StatusOptions = Omit<CliOptions, "errors"> & {
  readonly repositories?: readonly RepositorySeed[] | undefined
}

const runStatus = (
  handler: Handler,
  args: readonly string[],
  lines: string[],
  options: StatusOptions = {},
  errors?: string[],
) => {
  const { repositories = [], ...rest } = options
  return runCommand(rootProgram(statusCommand), args, lines, repositories, {
    ...rest,
    errors,
    http: handler,
  })
}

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

export { docsDirectory, lastJson, missingDocs, now, profiles, runStatus, statusViewer, team }
