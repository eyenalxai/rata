import { runTest } from "@test/app"
import { describe, expect, test } from "bun:test"
import { Effect, FileSystem } from "effect"

describe("the test app", () => {
  test("fails a missing file with PlatformError NotFound", async () => {
    const errors = await runTest(
      { files: { directories: [], files: new Map() } },
      Effect.gen(function* readMissingFile() {
        const fs = yield* FileSystem.FileSystem
        const read = yield* Effect.flip(fs.readFileString("/missing"))
        const stat = yield* Effect.flip(fs.stat("/missing"))
        return { read, stat }
      }),
    )

    expect(errors.read._tag).toBe("PlatformError")
    if (errors.read._tag === "PlatformError") {
      expect(errors.read.reason._tag).toBe("NotFound")
    }
    expect(errors.stat._tag).toBe("PlatformError")
    if (errors.stat._tag === "PlatformError") {
      expect(errors.stat.reason._tag).toBe("NotFound")
    }
  })
})
