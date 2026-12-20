import { Effect, Option } from "effect"

import type { RepoConfigService } from "@/config/repo"
import type { RepositoryIdentity } from "@/config/repo-identity"
import type { RepoConfig } from "@/config/repo/model"
import type { ContextResolveError, ResolveOptions } from "@/context/resolve/model"
import type { Viewer } from "@/linear/decode/viewer"
import type { CacheCredential } from "@/local/context-cache"

import { RepoConfigError, currentDirectory } from "@/config/repo"

type ContextSourcesDependencies = {
  readonly identity: RepositoryIdentity["Service"]
  readonly repoConfig: RepoConfigService["Service"]
  readonly loadViewer: (
    credential: CacheCredential,
    refresh: boolean,
    now: number,
  ) => Effect.Effect<Viewer, ContextResolveError>
}

const makeContextSources = ({ identity, loadViewer, repoConfig }: ContextSourcesDependencies) => {
  const locateRoot = Effect.fn("ContextResolver.locateRoot")(function* locateRepositoryRoot() {
    const directory = yield* currentDirectory
    const location = yield* identity
      .locate(directory)
      .pipe(
        Effect.mapError((error) => new RepoConfigError({ message: error.message, cause: error })),
      )
    return location.root
  })

  const loadConfig = (withTeam: boolean) =>
    Effect.gen(function* loadRepositoryConfig() {
      if (!withTeam) {
        return Option.none<RepoConfig>()
      }
      const directory = yield* currentDirectory
      return yield* repoConfig.read(directory)
    })

  const loadViewerFor = (options: ResolveOptions, credential: CacheCredential, now: number) =>
    options.viewer === false
      ? Effect.succeed(null)
      : loadViewer(credential, options.refresh === true, now)

  return { loadConfig, loadViewerFor, locateRoot }
}

export { makeContextSources }
