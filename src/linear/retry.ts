import { Duration, Effect, Schedule } from "effect"

import type { LinearApiError } from "@/linear/errors"

const maxRetries = 3

const retryPolicy: Schedule.Schedule<Duration.Duration, LinearApiError> = Schedule.exponential(
  "200 millis",
).pipe(
  Schedule.jittered,
  Schedule.modifyDelay((metadata) =>
    metadata.input._tag === "LinearRateLimitError" && metadata.input.retryAfterSeconds !== undefined
      ? Effect.succeed(Duration.seconds(metadata.input.retryAfterSeconds))
      : Effect.succeed(metadata.duration),
  ),
)

export { maxRetries, retryPolicy }
