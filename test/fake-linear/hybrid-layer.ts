import type { ApiLayerOptions } from "@test/fake-linear"
import type { MemorySeed } from "@test/fake-linear/gateway/model"
import type { Handler } from "@test/fake-linear/model"

import { databaseLayer } from "@test/database-harness"
import { memoryGatewayLayer } from "@test/fake-linear/gateway/layer"
import { defaultEnv } from "@test/fake-linear/model"
import { configLayer, platformLayer } from "@test/platform-layer"
import { Effect, Layer } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"

import { LinearClient } from "@/api/client"
import { appLayer } from "@/app/layer"
import { Auth } from "@/config/auth"
import { makeClient } from "@/linear/client"
import { authKey } from "@/linear/gateway"

const hybridApiLayer = (handler: Handler, seed: MemorySeed, options: ApiLayerOptions = {}) => {
  const http = HttpClient.make((request) =>
    Effect.succeed(HttpClientResponse.fromWeb(request, handler(request))),
  )
  const client = Layer.effect(
    LinearClient,
    Effect.gen(function* hybridLinearClient() {
      const auth = yield* Auth
      const httpClient = yield* HttpClient.HttpClient
      return LinearClient.of(makeClient(httpClient, authKey(auth)))
    }),
  )
  return appLayer({
    platform: platformLayer(
      options.files ?? new Map<string, string>(),
      options.stdio,
      options.terminal,
    ),
    http: Layer.succeed(HttpClient.HttpClient, http),
    database: databaseLayer(options.repositories, options.profiles, options.cache),
    config: configLayer(options.env ?? defaultEnv),
    gateway: memoryGatewayLayer(seed),
    client,
  })
}

export { hybridApiLayer }
