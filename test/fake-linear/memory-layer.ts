import type { CacheSeed, ProfileSeed, RepositorySeed } from "@test/database-harness"
import type { MemorySeed } from "@test/fake-linear/gateway/model"
import type { Stdio, Terminal } from "effect"

import { databaseLayer } from "@test/database-harness"
import { memoryGatewayLayer } from "@test/fake-linear/gateway/layer"
import { defaultEnv } from "@test/fake-linear/model"
import { configLayer, platformLayer } from "@test/platform-layer"
import { Effect, Layer } from "effect"
import { HttpClient } from "effect/http"

import type { LinearGatewayShape } from "@/linear/gateway"

import { appLayer } from "@/app/layer"
import { LinearGateway } from "@/linear/gateway"

type MemoryLayerOptions = {
  readonly files?: Map<string, string>
  readonly stdio?: Partial<Stdio.Stdio>
  readonly env?: Readonly<Record<string, string>>
  readonly repositories?: readonly RepositorySeed[]
  readonly profiles?: readonly ProfileSeed[]
  readonly cache?: CacheSeed
  readonly gateway?: LinearGatewayShape
  readonly terminal?: Terminal.Terminal | undefined
}

const unusedHttp = Layer.succeed(
  HttpClient.HttpClient,
  HttpClient.make(() => Effect.die("unused-http")),
)

const memoryApiLayer = (seed: MemorySeed, options: MemoryLayerOptions = {}) =>
  appLayer({
    platform: platformLayer(
      options.files ?? new Map<string, string>(),
      options.stdio,
      options.terminal,
    ),
    http: unusedHttp,
    database: databaseLayer(options.repositories, options.profiles, options.cache),
    config: configLayer(options.env ?? defaultEnv),
    gateway:
      options.gateway === undefined
        ? memoryGatewayLayer(seed)
        : Layer.succeed(LinearGateway, options.gateway),
  })

export { memoryApiLayer, type MemoryLayerOptions }
