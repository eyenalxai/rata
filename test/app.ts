import type { Handler } from "@test/fake-linear/model"
import type { CacheSeed, ProfileSeed, RepositorySeed } from "@test/fixtures/database"
import type { MemoryTree } from "@test/memory-file-system"
import type { FileSystem } from "effect"

import { defaultEnv } from "@test/fake-linear/model"
import { seededDatabaseLayer } from "@test/fixtures/database"
import { memoryFileSystem } from "@test/memory-file-system"
import {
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

import type { Database } from "@/db/database"
import type { LinearGatewayShape } from "@/linear/gateway"

import { LinearClient } from "@/api/client"
import { appLayer } from "@/app/layer"
import { helpLayer } from "@/cli/help"
import { Auth } from "@/config/auth"
import { makeClient } from "@/linear/client"
import { authKey, LinearGateway } from "@/linear/gateway"

type PlatformServices =
  | FileSystem.FileSystem
  | Path.Path
  | StdioModule.Stdio
  | TerminalModule.Terminal
  | ChildProcessSpawner.ChildProcessSpawner

type TestAppOptions = {
  readonly files?: MemoryTree | Map<string, string> | undefined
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
  columns: Effect.succeed(80),
  rows: Effect.succeed(24),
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

const httpClient = LayerModule.effect(
  LinearClient,
  Effect.gen(function* httpLinearClient() {
    const auth = yield* Auth
    const http = yield* HttpClientModule.HttpClient
    return LinearClient.of(makeClient(http, authKey(auth)))
  }),
)

const treeOf = (files: TestAppOptions["files"]): MemoryTree => {
  if (files === undefined) {
    return { directories: [], files: new Map() }
  }
  return files instanceof Map ? { directories: [], files } : files
}

const platformOf = (options: TestAppOptions): LayerModule.Layer<PlatformServices> =>
  LayerModule.mergeAll(
    memoryFileSystem(treeOf(options.files)),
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
  return LayerModule.mergeAll(
    appLayer({
      platform: platformOf(options),
      http,
      database:
        options.database ??
        seededDatabaseLayer(options.repositories, options.profiles, options.cache),
      config: ConfigProvider.layer(ConfigProvider.fromEnvRecord(options.env ?? defaultEnv)),
      ...(gateway === undefined ? {} : { gateway: LayerModule.succeed(LinearGateway, gateway) }),
      ...(gateway === undefined || handler === undefined ? {} : { client: httpClient }),
    }),
    TestConsole.layer,
    helpLayer,
  )
}

type TestAppLayer = ReturnType<typeof testApp>
type TestAppServices = LayerModule.Success<TestAppLayer>

const stringsOf = (values: readonly unknown[]): readonly string[] => values.map(String)

const runTest = <A, E>(
  options: TestAppOptions,
  effect: Effect.Effect<A, E, TestAppServices>,
  output?: TestOutput,
): Promise<A> =>
  Effect.gen(function* captureTestOutput() {
    const value = yield* effect
    const logs = yield* TestConsole.logLines
    const errors = yield* TestConsole.errorLines
    return { errors, logs, value }
  })
    .pipe(Effect.provide(testApp(options)), Effect.runPromise)
    .then(({ errors, logs, value }) => {
      if (output !== undefined) {
        if (output.errors === undefined) {
          output.lines.push(...stringsOf(errors), ...stringsOf(logs))
        } else {
          output.lines.push(...stringsOf(logs))
          output.errors.push(...stringsOf(errors))
        }
      }
      return value
    })

export { runTest, testApp, type TestAppOptions, type TestAppServices, type TestOutput }
