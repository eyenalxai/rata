import { ByteSize, Effect, FileSystem, Option, PlatformError } from "effect"

type MemoryTree = {
  readonly directories: readonly string[]
  readonly files: Map<string, string>
  readonly removeFailure?: "NotFound" | "PermissionDenied" | undefined
}

const fileInfo = (type: FileSystem.File.Type): FileSystem.File.Info => ({
  type,
  mtime: Option.none(),
  atime: Option.none(),
  birthtime: Option.none(),
  dev: 0,
  ino: Option.none(),
  mode: type === "Directory" ? 0o755 : 0o644,
  nlink: Option.none(),
  uid: Option.none(),
  gid: Option.none(),
  rdev: Option.none(),
  size: ByteSize.bytes(0),
  blksize: Option.none(),
  blocks: Option.none(),
})

const notFound = (method: string, target: string) =>
  PlatformError.systemError({
    _tag: "NotFound",
    module: "FileSystem",
    method,
    description: "No such file or directory",
    pathOrDescriptor: target,
  })

const memoryFileSystem = (tree: MemoryTree) =>
  FileSystem.layerNoop({
    exists: (target) => Effect.succeed(tree.directories.includes(target) || tree.files.has(target)),
    readFileString: (target) => {
      const content = tree.files.get(target)
      return content === undefined
        ? Effect.fail(notFound("readFileString", target))
        : Effect.succeed(content)
    },
    writeFileString: (target, data) =>
      Effect.sync(() => {
        tree.files.set(target, data)
      }),
    remove: (target) =>
      tree.removeFailure === undefined
        ? Effect.sync(() => {
            tree.files.delete(target)
          })
        : Effect.fail(
            PlatformError.systemError({
              _tag: tree.removeFailure,
              module: "FileSystem",
              method: "remove",
              pathOrDescriptor: target,
            }),
          ),
    stat: (target) => {
      if (tree.directories.includes(target)) {
        return Effect.succeed(fileInfo("Directory"))
      }
      if (tree.files.has(target)) {
        return Effect.succeed(fileInfo("File"))
      }
      return Effect.fail(notFound("stat", target))
    },
  })

export { memoryFileSystem, type MemoryTree }
