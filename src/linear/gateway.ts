import type { Redacted } from "effect"

import { Context, Effect, Layer } from "effect"
import { HttpClient } from "effect/http"

import type { LinearClientShape } from "@/linear/client"
import type { Viewer } from "@/linear/decode/viewer"
import type { LinearApiError } from "@/linear/errors"
import type { IssueReadOperations } from "@/linear/operations/issue"
import type { LabelReadOperations } from "@/linear/operations/label"
import type { ProjectReadOperations } from "@/linear/operations/project"
import type { TeamReadOperations } from "@/linear/operations/team"
import type { UserReadOperations } from "@/linear/operations/user"

import { Auth } from "@/config/auth"
import { makeClient } from "@/linear/client"
import { LinearAuthError, LinearInternalError } from "@/linear/errors"
import { makeIssueOperations } from "@/linear/operations/issue"
import { makeLabelOperations } from "@/linear/operations/label"
import { makeProjectOperations } from "@/linear/operations/project"
import { makeTeamOperations } from "@/linear/operations/team"
import { makeUserOperations } from "@/linear/operations/user"

type LinearGatewayShape = {
  // The client is the single raw transport: LinearClient adapts it for writes, reads use the typed operations.
  readonly client: LinearClientShape
  readonly viewer: Effect.Effect<Viewer, LinearApiError>
  readonly viewerWithKey: (apiKey: Redacted.Redacted) => Effect.Effect<Viewer, LinearApiError>
  readonly issue: IssueReadOperations
  readonly team: TeamReadOperations
  readonly label: LabelReadOperations
  readonly project: ProjectReadOperations
  readonly user: UserReadOperations
  readonly withKey: (apiKey: Redacted.Redacted) => LinearGatewayShape
}

const authKey = (auth: Auth["Service"]) => () =>
  auth.require.pipe(
    Effect.map((resolved) => resolved.key),
    Effect.catchTags({
      AuthStoreError: (error) =>
        Effect.fail(new LinearAuthError({ code: "auth", message: error.message, cause: error })),
      DatabaseError: (error) =>
        Effect.fail(new LinearInternalError({ message: error.message, cause: error })),
    }),
  )

const makeLinearGateway = (client: LinearClientShape): LinearGatewayShape => ({
  client,
  viewer: client.viewer,
  viewerWithKey: client.viewerWithKey,
  issue: makeIssueOperations(client.execute),
  team: makeTeamOperations(client.execute),
  label: makeLabelOperations(client.execute),
  project: makeProjectOperations(client.execute),
  user: makeUserOperations(client.execute),
  withKey: (apiKey) => makeLinearGateway(client.withKey(apiKey)),
})

class LinearGateway extends Context.Service<LinearGateway, LinearGatewayShape>()(
  "rata-cli/linear/gateway/LinearGateway",
) {
  static readonly layer = Layer.effect(
    LinearGateway,
    Effect.gen(function* linearGatewayLayer() {
      const auth = yield* Auth
      const http = yield* HttpClient.HttpClient
      return LinearGateway.of(makeLinearGateway(makeClient(http, authKey(auth))))
    }),
  )
}

export { authKey, LinearGateway, type LinearGatewayShape, makeLinearGateway }
