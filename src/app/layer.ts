import type { FileSystem, Path, Stdio, Terminal } from "effect"
import type { HttpClient } from "effect/http"
import type { ChildProcessSpawner } from "effect/process"

import { Layer } from "effect"

import type { Database, DatabaseError } from "@/db/database"

import { LinearClient } from "@/api/client"
import { LabelService } from "@/api/label"
import { ProjectService } from "@/api/project"
import { RepoTeam } from "@/api/repo-team"
import { TeamService } from "@/api/team"
import { Auth } from "@/config/auth"
import { IssueDefaultsService } from "@/config/defaults"
import { LinkService } from "@/config/link"
import { RepoConfigService } from "@/config/repo"
import { RepositoryIdentity } from "@/config/repo-identity"
import { ContextResolver } from "@/context/resolve"
import { TeamContext } from "@/context/team"
import { LinearGateway } from "@/linear/gateway"
import { ContextCache } from "@/local/context-cache"
import { IssueApply } from "@/tracker/apply"
import { IssuePublish } from "@/tracker/publish"
import { IssueReader } from "@/tracker/read"
import { IssueWorkflow } from "@/tracker/workflow"
import { IssueWriter } from "@/tracker/write"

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
  readonly database: Layer.Layer<Database, DatabaseError, DatabaseServices>
  readonly config: Layer.Layer<never>
  readonly gateway?: Layer.Layer<LinearGateway> | undefined
  readonly client?: Layer.Layer<LinearClient, never, Auth | HttpClient.HttpClient> | undefined
}

const appLayer = (adapters: AppAdapters) => {
  const database = adapters.database.pipe(
    Layer.provide(Layer.mergeAll(adapters.platform, adapters.config)),
  )
  const identity = RepositoryIdentity.layer.pipe(Layer.provide(adapters.platform))
  const repoConfig = RepoConfigService.layer.pipe(
    Layer.provide(Layer.mergeAll(database, identity, adapters.platform)),
  )
  const auth = Auth.layer.pipe(
    Layer.provide(Layer.mergeAll(repoConfig, database, adapters.platform)),
  )
  const gateway =
    adapters.gateway ?? LinearGateway.layer.pipe(Layer.provide(Layer.mergeAll(auth, adapters.http)))
  const client =
    adapters.client === undefined
      ? LinearClient.layer.pipe(Layer.provide(gateway))
      : adapters.client.pipe(Layer.provide(Layer.mergeAll(auth, adapters.http)))
  const teams = TeamService.layer.pipe(Layer.provide(Layer.mergeAll(gateway, client)))
  const contextCache = ContextCache.layer.pipe(Layer.provide(database))
  const contextResolver = ContextResolver.layer.pipe(
    Layer.provide(Layer.mergeAll(auth, gateway, teams, repoConfig, identity, contextCache)),
  )
  const repoTeam = RepoTeam.layer.pipe(Layer.provide(Layer.mergeAll(teams, repoConfig)))
  const teamContext = TeamContext.layer.pipe(Layer.provide(contextResolver))
  const labels = LabelService.layer.pipe(Layer.provide(Layer.mergeAll(gateway, client, repoTeam)))
  const projects = ProjectService.layer.pipe(
    Layer.provide(Layer.mergeAll(gateway, client, repoTeam)),
  )
  const reader = IssueReader.layer.pipe(Layer.provide(Layer.mergeAll(gateway, contextResolver)))
  const apply = IssueApply.layer.pipe(
    Layer.provide(Layer.mergeAll(gateway, contextResolver, reader)),
  )
  const workflow = IssueWorkflow.layer.pipe(Layer.provide(Layer.mergeAll(reader, apply)))
  const publish = IssuePublish.layer.pipe(Layer.provide(Layer.mergeAll(gateway, contextResolver)))
  const writer = IssueWriter.layer.pipe(Layer.provide(Layer.mergeAll(gateway, contextResolver)))
  const defaults = IssueDefaultsService.layer.pipe(
    Layer.provide(Layer.mergeAll(labels, repoConfig, repoTeam)),
  )
  const link = LinkService.layer.pipe(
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
    teamContext,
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

export { appLayer, type AppAdapters }
