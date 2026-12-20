import type { FileSystem, Path, Stdio, Terminal } from "effect"
import type { HttpClient } from "effect/http"
import type { ChildProcessSpawner } from "effect/process"

import { Layer } from "effect"

import type { LinearClient } from "@/api/client"
import type { Auth } from "@/config/auth"
import type { Database } from "@/db/database"
import type { LinearGateway } from "@/linear/gateway"

import { layer as linearClientLayer } from "@/api/client"
import { layer as labelServiceLayer } from "@/api/label"
import { layer as projectServiceLayer } from "@/api/project"
import { layer as repoTeamLayer } from "@/api/repo-team"
import { layer as teamServiceLayer } from "@/api/team"
import { layer as authLayer } from "@/config/auth"
import { layer as issueDefaultsLayer } from "@/config/defaults"
import { layer as linkLayer } from "@/config/link"
import { layer as repoConfigLayer } from "@/config/repo"
import { layer as repositoryIdentityLayer } from "@/config/repo-identity"
import { layer as contextResolverLayer } from "@/context/resolve"
import { layer as linearGatewayLayer } from "@/linear/gateway"
import { layer as contextCacheLayer } from "@/local/context-cache"
import { layer as issueApplyLayer } from "@/tracker/apply"
import { layer as issuePublishLayer } from "@/tracker/publish"
import { layer as issueReaderLayer } from "@/tracker/read"
import { layer as issueWorkflowLayer } from "@/tracker/workflow"
import { layer as issueWriterLayer } from "@/tracker/write"

type PlatformServices =
  | FileSystem.FileSystem
  | Path.Path
  | Stdio.Stdio
  | Terminal.Terminal
  | ChildProcessSpawner.ChildProcessSpawner

type DatabaseServices = FileSystem.FileSystem | Path.Path

type AppAdapters = {
  readonly platform: Layer.Layer<PlatformServices>
  readonly http: Layer.Layer<HttpClient.HttpClient>
  readonly database: Layer.Layer<Database, never, DatabaseServices>
  readonly config: Layer.Layer<never>
  readonly gateway?: Layer.Layer<LinearGateway> | undefined
  readonly client?: Layer.Layer<LinearClient, never, Auth | HttpClient.HttpClient> | undefined
}

const appLayer = (adapters: AppAdapters) => {
  const database = adapters.database.pipe(
    Layer.provide(Layer.mergeAll(adapters.platform, adapters.config)),
  )
  const identity = repositoryIdentityLayer.pipe(Layer.provide(adapters.platform))
  const repoConfig = repoConfigLayer.pipe(
    Layer.provide(Layer.mergeAll(database, identity, adapters.platform)),
  )
  const auth = authLayer.pipe(
    Layer.provide(Layer.mergeAll(repoConfig, database, adapters.platform)),
  )
  const gateway =
    adapters.gateway ?? linearGatewayLayer.pipe(Layer.provide(Layer.mergeAll(auth, adapters.http)))
  const client =
    adapters.client === undefined
      ? linearClientLayer.pipe(Layer.provide(gateway))
      : adapters.client.pipe(Layer.provide(Layer.mergeAll(auth, adapters.http)))
  const teams = teamServiceLayer.pipe(Layer.provide(Layer.mergeAll(gateway, client)))
  const contextCache = contextCacheLayer.pipe(Layer.provide(database))
  const contextResolver = contextResolverLayer.pipe(
    Layer.provide(Layer.mergeAll(auth, gateway, teams, repoConfig, identity, contextCache)),
  )
  const repoTeam = repoTeamLayer.pipe(Layer.provide(Layer.mergeAll(teams, repoConfig)))
  const labels = labelServiceLayer.pipe(Layer.provide(Layer.mergeAll(gateway, client, repoTeam)))
  const projects = projectServiceLayer.pipe(
    Layer.provide(Layer.mergeAll(gateway, client, repoTeam)),
  )
  const reader = issueReaderLayer.pipe(Layer.provide(Layer.mergeAll(gateway, contextResolver)))
  const apply = issueApplyLayer.pipe(
    Layer.provide(Layer.mergeAll(gateway, contextResolver, reader)),
  )
  const workflow = issueWorkflowLayer.pipe(Layer.provide(Layer.mergeAll(reader, apply)))
  const publish = issuePublishLayer.pipe(Layer.provide(Layer.mergeAll(gateway, contextResolver)))
  const writer = issueWriterLayer.pipe(Layer.provide(Layer.mergeAll(gateway, contextResolver)))
  const defaults = issueDefaultsLayer.pipe(
    Layer.provide(Layer.mergeAll(labels, repoConfig, repoTeam, contextResolver, gateway)),
  )
  const link = linkLayer.pipe(
    Layer.provide(
      Layer.mergeAll(teams, labels, repoConfig, adapters.platform, auth, gateway, contextCache),
    ),
  )
  return Layer.mergeAll(
    adapters.platform,
    adapters.config,
    database,
    auth,
    gateway,
    client,
    teams,
    repoTeam,
    contextCache,
    contextResolver,
    reader,
    apply,
    workflow,
    publish,
    writer,
    labels,
    projects,
    repoConfig,
    identity,
    defaults,
    link,
  )
}

export { appLayer, type AppAdapters, type PlatformServices }
