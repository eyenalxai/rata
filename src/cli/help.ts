import type { HelpDoc } from "effect/cli"

import { Array as Arr, Context } from "effect"
import { CliOutput, Command } from "effect/cli"

const agentNotes = Arr.join(
  [
    "AGENT NOTES",
    "  Run `rata <command> --help` for the flags of this command.",
    "  --dry-run prints the actions without writing.",
    "  --body-file - reads the body from standard input.",
    "  A list returns one page. Use --all to drain every page.",
  ],
  "\n",
)

const suppressedHelp = "\u0000rata.suppressedHelp\u0000"

const AgentNotes = Context.Reference<boolean>("rata-cli/cli/help/AgentNotes", {
  defaultValue: () => false,
})

const Selectable = Context.Reference<boolean>("rata-cli/cli/help/Selectable", {
  defaultValue: () => false,
})

const ModernOutput = Context.Reference<boolean>("rata-cli/cli/help/ModernOutput", {
  defaultValue: () => false,
})

const withAgentNotes = <Name extends string, Input, E, R, ContextInput>(
  command: Command.Command<Name, Input, ContextInput, E, R>,
): Command.Command<Name, Input, ContextInput, E, R> => Command.annotate(command, AgentNotes, true)

const withSelectable = <Name extends string, Input, E, R, ContextInput>(
  command: Command.Command<Name, Input, ContextInput, E, R>,
): Command.Command<Name, Input, ContextInput, E, R> => Command.annotate(command, Selectable, true)

const withModernOutput = <Name extends string, Input, E, R, ContextInput>(
  command: Command.Command<Name, Input, ContextInput, E, R>,
): Command.Command<Name, Input, ContextInput, E, R> => Command.annotate(command, ModernOutput, true)

const defaultFormatter = CliOutput.defaultFormatter()
const filterGlobalFlags = (doc: HelpDoc.HelpDoc): HelpDoc.HelpDoc => {
  const modern = Context.get(doc.annotations, ModernOutput)
  const selectable = Context.get(doc.annotations, Selectable)
  const globalFlags =
    doc.globalFlags === undefined
      ? undefined
      : Arr.filter(doc.globalFlags, (flag) => {
          if (flag.name === "format") {
            return modern
          }
          if (flag.name === "select") {
            return modern && selectable
          }
          if (flag.name === "json" || flag.name === "fields") {
            return !modern
          }
          return true
        })
  return { ...doc, ...(globalFlags === undefined ? null : { globalFlags }) }
}

let suppressHelp = false

const setSuppressHelp = (value: boolean): void => {
  suppressHelp = value
}

const helpFormatter: CliOutput.Formatter = {
  formatHelpDoc: (doc: HelpDoc.HelpDoc) => {
    if (suppressHelp) {
      return suppressedHelp
    }
    const text = defaultFormatter.formatHelpDoc(filterGlobalFlags(doc))
    return Context.get(doc.annotations, AgentNotes) ? `${text}\n\n${agentNotes}` : text
  },
  formatCliError: defaultFormatter.formatCliError,
  formatError: defaultFormatter.formatError,
  formatVersion: defaultFormatter.formatVersion,
  formatErrors: defaultFormatter.formatErrors,
}

const helpLayer = CliOutput.layer(helpFormatter)

export {
  helpLayer,
  ModernOutput,
  Selectable,
  setSuppressHelp,
  suppressedHelp,
  withAgentNotes,
  withModernOutput,
  withSelectable,
}
