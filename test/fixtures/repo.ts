import type { RepositorySeed } from "@test/fixtures/database"
import type { MemoryTree } from "@test/memory-file-system"
import type { Effect } from "effect"

import { runTest } from "@test/app"

import type { RepoConfigService } from "@/config/repo"
import type { Database } from "@/db/database"

const withRepoConfig = <A, E>(
  tree: MemoryTree,
  lines: string[],
  use: Effect.Effect<A, E, RepoConfigService | Database>,
  errors?: string[],
  repositories: readonly RepositorySeed[] = [],
): Promise<A> =>
  runTest({ files: tree, repositories }, use, errors === undefined ? { lines } : { errors, lines })

const emptyDefaults = {
  teamId: null,
  defaultAssignee: null,
  defaultLabels: null,
  defaultPriority: null,
}

const repoTree: MemoryTree = {
  directories: ["/repo", "/repo/.git", "/repo/src"],
  files: new Map(),
}

const worktreeTree: MemoryTree = {
  directories: [
    "/repo",
    "/repo/.git",
    "/repo/.git/worktrees",
    "/repo/.git/worktrees/topic",
    "/topic",
    "/topic/src",
  ],
  files: new Map([
    ["/topic/.git", "gitdir: /repo/.git/worktrees/topic\n"],
    ["/repo/.git/worktrees/topic/commondir", "../..\n"],
  ]),
}

const nonGitTree: MemoryTree = {
  directories: ["/data", "/data/project", "/data/project/src"],
  files: new Map(),
}

export { emptyDefaults, nonGitTree, repoTree, withRepoConfig, worktreeTree }
