import { Array as Arr } from "effect"

import type { ResolveOptions } from "@/context/resolve/model"

const profileKey = (profile: string | null): string => profile ?? "env"

const resolveKey = (options: ResolveOptions): string =>
  Arr.join(
    [
      options.team ?? "",
      options.teamId ?? "",
      options.viewer === false ? "no-viewer" : "viewer",
      options.withTeam === false ? "no-team" : "team",
    ],
    "|",
  )

export { profileKey, resolveKey }
