#!/usr/bin/env bun
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { ConfigProvider, Effect } from "effect"
import { FetchHttpClient } from "effect/http"

import { appLayer } from "@/app/layer"
import { toTrackerError } from "@/cli/error-report"
import { helpLayer } from "@/cli/help"
import { reportTrackerError } from "@/cli/output"
import { commandGroups, createRoot } from "@/cli/registry"
import { runCli } from "@/cli/runner"
import { layer as databaseServiceLayer } from "@/db/database"

const version = "0.14.0"

const program = createRoot(commandGroups).pipe(
  Effect.flatMap((root) => runCli(version, root)),
  Effect.catchTag("SurfaceError", (error) => reportTrackerError(toTrackerError(error), false)),
  Effect.tap((exit) =>
    Effect.sync(() => {
      process.exitCode = exit.code
    }),
  ),
)

BunRuntime.runMain(
  program.pipe(
    Effect.provide([
      appLayer({
        platform: BunServices.layer,
        http: FetchHttpClient.layer,
        database: databaseServiceLayer,
        config: ConfigProvider.layer(ConfigProvider.fromEnv()),
      }),
      helpLayer,
    ]),
  ),
)
