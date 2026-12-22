import { afterEach, describe, expect, test } from "bun:test"
import { Array as Arr, Predicate, String as Str } from "effect"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"

const directories: string[] = []

const temporaryDirectory = async (): Promise<string> => {
  const directory = await mkdtemp(path.join(tmpdir(), "rata-failure-"))
  directories.push(directory)
  return directory
}

const baseEnv = (): Record<string, string | undefined> => {
  const env = { ...Bun.env }
  delete env.LINEAR_API_KEY
  return env
}

const run = async (
  args: readonly string[],
  overrides: Readonly<Record<string, string>>,
): Promise<{ readonly exitCode: number; readonly output: string }> => {
  const child = Bun.spawn([process.execPath, "src/main.ts", ...args], {
    cwd: path.resolve(import.meta.dir, ".."),
    env: { ...baseEnv(), ...overrides },
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { exitCode, output: Str.trim(`${stdout}${stderr}`) }
}

const errorCode = (output: string): string | undefined => {
  const parsed: unknown = JSON.parse(output)
  if (!Predicate.isObject(parsed)) {
    return undefined
  }
  const error = parsed.error
  if (!Predicate.isObject(error)) {
    return undefined
  }
  return Predicate.isString(error.code) ? error.code : undefined
}

afterEach(async () => {
  await Promise.all(
    Arr.map(directories.splice(0), (directory) => rm(directory, { recursive: true, force: true })),
  )
})

describe("failure paths", () => {
  test("reports a missing key as an auth error", async () => {
    const directory = await temporaryDirectory()
    const result = await run(["admin", "auth", "status"], {
      HOME: directory,
      XDG_DATA_HOME: path.join(directory, "data"),
    })

    expect(result.exitCode).toBe(5)
    expect(errorCode(result.output)).toBe("auth")
  })

  test("reports a database-open failure as internal for admin auth status", async () => {
    const result = await run(["admin", "auth", "status"], {
      HOME: "/proc",
      XDG_DATA_HOME: "/proc/data",
    })

    expect(result.exitCode).toBe(1)
    expect(errorCode(result.output)).toBe("internal")
  })

  test("reports a database failure during gateway auth as internal", async () => {
    const result = await run(["admin", "team", "list", "--format", "json"], {
      HOME: "/proc",
      XDG_DATA_HOME: "/proc/data",
    })

    expect(result.exitCode).toBe(1)
    expect(errorCode(result.output)).toBe("internal")
  })

  test("reports a database-open failure as internal for a summary read", async () => {
    const result = await run(["issue", "RAT-1", "--summary", "--format", "json"], {
      HOME: "/proc",
      XDG_DATA_HOME: "/proc/data",
    })

    expect(result.exitCode).toBe(1)
    expect(errorCode(result.output)).toBe("internal")
  })
})
