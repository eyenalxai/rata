import { Effect, Option } from "effect"

import type { ContextResolveError } from "@/context/resolve/model"
import type { Viewer } from "@/linear/decode/viewer"
import type { LinearGateway } from "@/linear/gateway"
import type { CacheCredential, ContextCache } from "@/local/context-cache"

type ViewerLoaderDependencies = {
  readonly cache: ContextCache["Service"]
  readonly gateway: LinearGateway["Service"]
}

const makeViewerLoader = ({ cache, gateway }: ViewerLoaderDependencies) =>
  Effect.fn("ContextResolver.loadViewer")(function* loadContextViewer(
    credential: CacheCredential,
    refresh: boolean,
    now: number,
  ): Effect.fn.Return<Viewer, ContextResolveError> {
    if (!refresh) {
      const cached = yield* cache.readViewer(credential, now)
      if (Option.isSome(cached)) {
        return cached.value.viewer
      }
    }
    const viewer = yield* gateway.viewer
    yield* cache.writeViewer(credential, viewer, now)
    return viewer
  })

export { makeViewerLoader }
