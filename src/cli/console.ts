import type { Console } from "effect"

import { suppressedHelp } from "@/cli/help"

const dropSuppressedHelp = (base: Console.Console): Console.Console => ({
  assert: base.assert.bind(base),
  clear: base.clear.bind(base),
  count: base.count.bind(base),
  countReset: base.countReset.bind(base),
  debug: base.debug.bind(base),
  dir: base.dir.bind(base),
  dirxml: base.dirxml.bind(base),
  error: base.error.bind(base),
  group: base.group.bind(base),
  groupCollapsed: base.groupCollapsed.bind(base),
  groupEnd: base.groupEnd.bind(base),
  info: base.info.bind(base),
  log: (...args: readonly unknown[]) => {
    if (args.length === 1 && args[0] === suppressedHelp) {
      return
    }
    base.log(...args)
  },
  table: base.table.bind(base),
  time: base.time.bind(base),
  timeEnd: base.timeEnd.bind(base),
  timeLog: base.timeLog.bind(base),
  trace: base.trace.bind(base),
  warn: base.warn.bind(base),
})

export { dropSuppressedHelp }
