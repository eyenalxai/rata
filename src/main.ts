#!/usr/bin/env bun
import { BunRuntime, BunServices } from "@effect/platform-bun"
import { ConfigProvider, Effect, Layer } from "effect"
import { FetchHttpClient } from "effect/http"

import { appLayer } from "@/app/layer"
import { toTrackerError } from "@/cli/error-report"
import { helpLayer } from "@/cli/help"
import { reportTrackerError } from "@/cli/output"
import { commandGroups, createRoot } from "@/cli/registry"
import { runCli } from "@/cli/runner"
import { Database } from "@/db/database"

const version = "0.11.0"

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
    Effect.provide(
      Layer.mergeAll(
        appLayer({
          platform: BunServices.layer,
          http: FetchHttpClient.layer,
          database: Database.layer,
          config: ConfigProvider.layer(ConfigProvider.fromEnv()),
        }),
        helpLayer,
      ),
    ),
  ),
)
