import {
  Array as Arr,
  ByteSize,
  Effect,
  FileSystem,
  Option,
  PlatformError,
  String as Str,
} from "effect"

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
  dev: 0n,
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

const memoryTree = (
  files: Map<string, string> = new Map<string, string>(),
  directories: readonly string[] = [],
): MemoryTree => ({ directories, files })

const memoryFileSystem = (tree: MemoryTree) => {
  const directories = new Set<string>(tree.directories)
  return FileSystem.layerNoop({
    exists: (target) => Effect.succeed(directories.has(target) || tree.files.has(target)),
    readFileString: (target) => {
      const content = tree.files.get(target)
      return content === undefined
        ? Effect.fail(notFound("readFileString", target))
        : Effect.succeed(content)
    },
    readDirectory: (target) => {
      if (!directories.has(target)) {
        return Effect.fail(notFound("readDirectory", target))
      }
      const prefix = Str.endsWith("/")(target) ? target : `${target}/`
      const entries = new Set<string>()
      for (const file of tree.files.keys()) {
        if (Str.startsWith(prefix)(file)) {
          const name = Str.split("/")(Str.slice(prefix.length)(file))[0]
          if (name !== undefined && name !== "") {
            entries.add(name)
          }
        }
      }
      for (const directory of directories) {
        if (Str.startsWith(prefix)(directory)) {
          const name = Str.split("/")(Str.slice(prefix.length)(directory))[0]
          if (name !== undefined && name !== "") {
            entries.add(name)
          }
        }
      }
      return Effect.succeed([...entries])
    },
    writeFileString: (target, data) =>
      Effect.sync(() => {
        tree.files.set(target, data)
      }),
    makeDirectory: (target) =>
      Effect.sync(() => {
        const parts = Arr.filter(Str.split("/")(target), Boolean)
        for (let index = 1; index <= parts.length; index += 1) {
          directories.add(`/${Arr.join(parts.slice(0, index), "/")}`)
        }
      }),
    chmod: () => Effect.void,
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
      if (directories.has(target)) {
        return Effect.succeed(fileInfo("Directory"))
      }
      if (tree.files.has(target)) {
        return Effect.succeed(fileInfo("File"))
      }
      return Effect.fail(notFound("stat", target))
    },
  })
}

export { memoryFileSystem, memoryTree, type MemoryTree }
