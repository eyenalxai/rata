import { runTest } from "@test/app"
import { describe, expect, test } from "bun:test"
import { Console, Effect, FileSystem } from "effect"

describe("the test app", () => {
  test("captures standard output and standard error with TestConsole", async () => {
    const lines: string[] = []
    const errors: string[] = []

    await runTest(
      {},
      Effect.gen(function* writeBothStreams() {
        yield* Console.log("standard output")
        yield* Console.error("standard error")
      }),
      { errors, lines },
    )

    expect(lines).toEqual(["standard output"])
    expect(errors).toEqual(["standard error"])
  })

  test("fails a missing file with PlatformError NotFound", async () => {
    const error = await runTest(
      { files: { directories: [], files: new Map() } },
      Effect.gen(function* readMissingFile() {
        const fs = yield* FileSystem.FileSystem
        return yield* Effect.flip(fs.readFileString("/missing"))
      }),
    )

    expect(error._tag).toBe("PlatformError")
    if (error._tag === "PlatformError") {
      expect(error.reason._tag).toBe("NotFound")
    }
  })
})
