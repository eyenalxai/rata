import type { Cause } from "effect"

import { Effect, Option, Queue, Terminal } from "effect"

const key = (name: string): Terminal.UserInput => ({
  input: Option.none(),
  key: { name, ctrl: false, meta: false, shift: false },
})

const typed = (value: string): Terminal.UserInput => ({
  input: Option.some(value),
  key: { name: value, ctrl: false, meta: false, shift: false },
})

const ctrlC = (): Terminal.UserInput => ({
  input: Option.some("\u0003"),
  key: { name: "c", ctrl: true, meta: false, shift: false },
})

const terminalDimensions: Terminal.Size = { columns: 80, rows: 24 }

const terminalSize = Effect.gen(function* fakeTerminalSize() {
  const queue = yield* Queue.make<Terminal.Size, Cause.Done>()
  yield* Queue.offer(queue, terminalDimensions)
  return queue
})

const fakeTerminal = (
  input: readonly Terminal.UserInput[],
  output: string[] = [],
): Terminal.Terminal => {
  let shared = Option.none<Queue.Queue<Terminal.UserInput, Cause.Done>>()
  return Terminal.make({
    columns: Effect.succeed(terminalDimensions.columns),
    rows: Effect.succeed(terminalDimensions.rows),
    size: terminalSize,
    readInput: Effect.gen(function* readInput() {
      if (Option.isSome(shared)) {
        return shared.value
      }
      const queue = yield* Queue.make<Terminal.UserInput, Cause.Done>()
      yield* Queue.offerAll(queue, input)
      yield* Queue.end(queue)
      shared = Option.some(queue)
      return queue
    }),
    readLine: Effect.die("unused"),
    display: (text) =>
      Effect.sync(() => {
        output.push(text)
      }),
  })
}

export { ctrlC, fakeTerminal, key, terminalDimensions, terminalSize, typed }
