import type { Handler } from "@test/fake-linear/model"
import type { CacheSeed } from "@test/fixtures/cache"
import type { ProfileSeed, RepositorySeed } from "@test/fixtures/database"
import type { MemoryTree } from "@test/memory-file-system"

import { defaultEnv } from "@test/fake-linear/model"
import { seedCacheLayer } from "@test/fixtures/cache"
import { seededDatabaseLayer } from "@test/fixtures/database"
import { memoryFileSystem } from "@test/memory-file-system"
import { terminalDimensions, terminalSize } from "@test/terminal-harness"
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  Layer as LayerModule,
  Path,
  Stdio as StdioModule,
  Terminal as TerminalModule,
} from "effect"
import { HttpClient as HttpClientModule, HttpClientResponse } from "effect/http"
import { ChildProcessSpawner } from "effect/process"
import { TestConsole } from "effect/testing"

import type { PlatformServices } from "@/app/layer"
import type { Database } from "@/db/database"
import type { LinearGatewayShape } from "@/linear/gateway"

import { appLayer } from "@/app/layer"
import { helpLayer } from "@/cli/help"
import { Auth } from "@/config/auth"
import { makeClient } from "@/linear/client"
import { authKey, LinearGateway } from "@/linear/gateway"

type TestAppOptions = {
  readonly files?: MemoryTree | undefined
  readonly env?: Readonly<Record<string, string>> | undefined
  readonly stdio?: Partial<StdioModule.Stdio> | undefined
  readonly terminal?: TerminalModule.Terminal | undefined
  readonly http?: Handler | undefined
  readonly gateway?: LinearGatewayShape | undefined
  readonly database?: LayerModule.Layer<Database> | undefined
  readonly repositories?: readonly RepositorySeed[] | undefined
  readonly profiles?: readonly ProfileSeed[] | undefined
  readonly cache?: CacheSeed | undefined
}

type TestOutput = {
  readonly lines: string[]
  readonly errors?: string[] | undefined
}

const defaultTerminal = TerminalModule.make({
  columns: Effect.succeed(terminalDimensions.columns),
  rows: Effect.succeed(terminalDimensions.rows),
  size: terminalSize,
  readInput: Effect.die("unused-terminal-input"),
  readLine: Effect.die("unused-terminal-line"),
  display: () => Effect.void,
})

const unusedHttp = LayerModule.succeed(
  HttpClientModule.HttpClient,
  HttpClientModule.make(() => Effect.die("unused-http")),
)

const handlerHttp = (handler: Handler) =>
  LayerModule.succeed(
    HttpClientModule.HttpClient,
    HttpClientModule.make((request) =>
      Effect.succeed(HttpClientResponse.fromWeb(request, handler(request))),
    ),
  )

const scopeGateway = (
  gateway: LinearGatewayShape,
  client: LinearGatewayShape["client"],
): LinearGatewayShape => ({
  ...gateway,
  client,
  withKey: (apiKey) => scopeGateway(gateway.withKey(apiKey), client.withKey(apiKey)),
})

const httpGateway = (gateway: LinearGatewayShape) =>
  LayerModule.effect(
    LinearGateway,
    Effect.gen(function* httpLinearGateway() {
      const auth = yield* Auth
      const http = yield* HttpClientModule.HttpClient
      return LinearGateway.of(scopeGateway(gateway, makeClient(http, authKey(auth))))
    }),
  )

const platformOf = (options: TestAppOptions): LayerModule.Layer<PlatformServices> =>
  LayerModule.mergeAll(
    memoryFileSystem(options.files ?? { directories: [], files: new Map() }),
    Path.layer,
    StdioModule.layerTest(options.stdio ?? {}),
    LayerModule.succeed(TerminalModule.Terminal, options.terminal ?? defaultTerminal),
    LayerModule.succeed(
      ChildProcessSpawner.ChildProcessSpawner,
      ChildProcessSpawner.make(() => Effect.die("unused-child-process")),
    ),
  )

const testApp = (options: TestAppOptions = {}) => {
  const handler = options.http
  const gateway = options.gateway
  const http = handler === undefined ? unusedHttp : handlerHttp(handler)
  const base = LayerModule.mergeAll(
    appLayer({
      platform: platformOf(options),
      http,
      database: options.database ?? seededDatabaseLayer(options.repositories, options.profiles),
      config: ConfigProvider.layer(ConfigProvider.fromEnvRecord(options.env ?? defaultEnv)),
      ...(gateway === undefined
        ? null
        : {
            gateway:
              handler === undefined
                ? LayerModule.succeed(LinearGateway, gateway)
                : httpGateway(gateway),
          }),
    }),
    TestConsole.layer,
    helpLayer,
  )
  return LayerModule.provideMerge(seedCacheLayer(options.cache), base)
}

type TestAppLayer = ReturnType<typeof testApp>
type TestAppServices = LayerModule.Success<TestAppLayer>

const stringsOf = (values: readonly unknown[]): readonly string[] => Arr.map(values, String)

const writeOutput = (
  output: TestOutput | undefined,
  logs: readonly unknown[],
  errors: readonly unknown[],
): void => {
  if (output === undefined) {
    return
  }
  if (output.errors === undefined) {
    output.lines.push(...stringsOf(errors), ...stringsOf(logs))
    return
  }
  output.lines.push(...stringsOf(logs))
  output.errors.push(...stringsOf(errors))
}

const runTest = <A, E>(
  options: TestAppOptions,
  effect: Effect.Effect<A, E, TestAppServices>,
  output?: TestOutput,
): Promise<A> =>
  effect.pipe(
    Effect.onExit(() =>
      Effect.gen(function* captureTestOutput() {
        const logs = yield* TestConsole.logLines
        const errors = yield* TestConsole.errorLines
        yield* Effect.sync(() => {
          writeOutput(output, logs, errors)
        })
      }),
    ),
    Effect.provide(testApp(options)),
    Effect.runPromise,
  )

export { runTest, testApp, type TestAppOptions, type TestAppServices, type TestOutput }
