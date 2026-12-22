import type { Effect } from "effect"

import type { TeamNotFoundError, TeamResolutionError } from "@/api/team"
import type { AuthStoreError } from "@/config/auth/error"
import type { RepoConfigError } from "@/config/repo"
import type {
  ContextLabelNotFoundError,
  ContextStateNotFoundError,
  ResolvedContext,
  ResolvedTeam,
} from "@/context/model"
import type { DatabaseError } from "@/db/database"
import type { TeamId } from "@/domain/id"
import type { Team, TeamLabel, TeamState } from "@/linear/decode/team"
import type { Viewer } from "@/linear/decode/viewer"
import type { LinearApiError } from "@/linear/errors"
import type { ContextCacheError } from "@/local/context-cache"

type ContextResolveError =
  | AuthStoreError
  | ContextCacheError
  | DatabaseError
  | LinearApiError
  | RepoConfigError
  | TeamNotFoundError
  | TeamResolutionError

type ResolveTeamError = LinearApiError | RepoConfigError | TeamNotFoundError | TeamResolutionError

type ResolveTeamOptions = {
  readonly team?: string | undefined
  readonly unlinkedMessage?: string | undefined
}

type ResolvedTeamLink = {
  readonly team: Team
  readonly warning: string | null
}

type ResolveOptions = {
  readonly refresh?: boolean | undefined
  readonly team?: string | undefined
  readonly teamId?: TeamId | undefined
  readonly requireTeam?: boolean | undefined
  readonly viewer?: boolean | undefined
  readonly withTeam?: boolean | undefined
}

type NameRequest = {
  readonly states?: readonly string[] | undefined
  readonly labels?: readonly string[] | undefined
}

type ResolvedNames = {
  readonly states: ReadonlyMap<string, TeamState>
  readonly labels: ReadonlyMap<string, TeamLabel>
}

type ContextResolverShape = {
  readonly resolve: (
    options?: ResolveOptions,
  ) => Effect.Effect<ResolvedContext, ContextResolveError>
  readonly resolveNames: (
    context: ResolvedContext,
    request: NameRequest,
  ) => Effect.Effect<
    ResolvedNames,
    ContextResolveError | ContextLabelNotFoundError | ContextStateNotFoundError
  >
  readonly resolveTeam: (
    options?: ResolveTeamOptions,
  ) => Effect.Effect<ResolvedTeamLink, ResolveTeamError>
  readonly viewer: (context: ResolvedContext) => Effect.Effect<Viewer, ContextResolveError>
}

type LinkedTeam = {
  readonly team: ResolvedTeam | null
  readonly missing: boolean
  readonly warning: string | null
}

export {
  type ContextResolveError,
  type ContextResolverShape,
  type LinkedTeam,
  type NameRequest,
  type ResolveOptions,
  type ResolvedNames,
  type ResolvedTeamLink,
  type ResolveTeamError,
  type ResolveTeamOptions,
}
