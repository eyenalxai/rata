import type { Command as CliCommand } from "effect/cli"

import { Context, Effect, Option, Predicate, Schema } from "effect"
import { Param, Primitive } from "effect/cli"

type SurfaceParam = {
  readonly name: string
  readonly kind: "argument" | "flag"
  readonly type: string
  readonly description: string | null
  readonly required: boolean
  readonly variadic: boolean
  readonly aliases: readonly string[]
  readonly choices: readonly string[]
}

type SurfaceNode = {
  readonly kind: "command" | "group"
  readonly name: string
  readonly path: readonly string[]
  readonly summary: string
  readonly params: readonly SurfaceParam[]
  readonly examples: readonly CliCommand.Command.Example[]
  readonly children: readonly SurfaceNode[]
}

type Surface = {
  readonly roots: readonly SurfaceNode[]
  readonly globalParams: readonly SurfaceParam[]
}

type CommandMetadata = {
  readonly input: CliCommand.Command.Config
}

const CommandMetadata = Context.Reference<CommandMetadata | null>(
  "rata-cli/cli/surface/CommandMetadata",
  { defaultValue: () => null },
)

const CommandSurface = Context.Service<Surface, Surface>()("rata-cli/cli/surface/CommandSurface")

class SurfaceError extends Schema.TaggedError<SurfaceError>()("SurfaceError", {
  code: Schema.tag("internal"),
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

const collectParams = (config: CliCommand.Command.Config): readonly Param.Any[] => {
  const params: Param.Any[] = []
  const visit = (value: unknown): void => {
    if (Param.isParam(value)) {
      params.push(value)
      return
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        visit(item)
      }
      return
    }
    if (Predicate.isObject(value)) {
      for (const item of Object.values(value)) {
        visit(item)
      }
    }
  }
  visit(config)
  return params
}

type ParamShape = {
  readonly kind: "argument" | "flag"
  readonly optional: boolean
  readonly variadic: boolean
  readonly singles: readonly Param.Single<Param.ParamKind, unknown>[]
}

const shapeOf = (param: Param.Any): Effect.Effect<ParamShape, SurfaceError> => {
  if (Param.isSingle(param)) {
    return Effect.succeed({ kind: param.kind, optional: false, variadic: false, singles: [param] })
  }
  if (Predicate.hasProperty("param")(param) && Param.isParam(param.param)) {
    const min = Predicate.hasProperty("min")(param) ? param.min : undefined
    const allowsZero = Option.isOption(min) && Option.isSome(min) && min.value === 0
    return Effect.map(shapeOf(param.param), (shape) => ({
      ...shape,
      optional: shape.optional || param._tag === "Optional" || allowsZero,
      variadic: shape.variadic || param._tag === "Variadic",
    }))
  }
  return Effect.fail(
    new SurfaceError({
      message: `The command surface cannot read the ${param._tag} parameter wrapper.`,
    }),
  )
}

const choiceKeysOf = (
  single: Param.Single<Param.ParamKind, unknown>,
): Effect.Effect<readonly string[], SurfaceError> => {
  const primitive = single.primitiveType
  if (!Predicate.hasProperty("choiceKeys")(primitive)) {
    return Effect.succeed([])
  }
  if (!Array.isArray(primitive.choiceKeys)) {
    return Effect.fail(
      new SurfaceError({
        message: `The command surface cannot read the choices for --${single.name}.`,
      }),
    )
  }
  const choices = primitive.choiceKeys.filter((key): key is string => typeof key === "string")
  return choices.length === 0
    ? Effect.fail(
        new SurfaceError({
          message: `The command surface cannot read the choices for --${single.name}.`,
        }),
      )
    : Effect.succeed(choices)
}

const paramDocOf = (
  shape: ParamShape,
  single: Param.Single<Param.ParamKind, unknown>,
): Effect.Effect<SurfaceParam, SurfaceError> =>
  Effect.map(choiceKeysOf(single), (choices) => ({
    name: single.name,
    kind: shape.kind,
    type: single.typeName ?? Primitive.getTypeName(single.primitiveType),
    description: Option.getOrNull(single.description),
    required: !shape.optional,
    variadic: shape.variadic,
    aliases: single.aliases,
    choices,
  }))

const paramDocsOf = (
  params: readonly Param.Any[],
): Effect.Effect<readonly SurfaceParam[], SurfaceError> =>
  Effect.forEach(params, (param) =>
    Effect.flatMap(shapeOf(param), (shape) =>
      Effect.forEach(
        shape.singles.filter((single) => !single.hidden),
        (single) => paramDocOf(shape, single),
      ),
    ),
  ).pipe(Effect.map((groups) => groups.flat()))

const paramDocs = (
  config: CliCommand.Command.Config,
): Effect.Effect<readonly SurfaceParam[], SurfaceError> => paramDocsOf(collectParams(config))

const nodeOf = (
  command: CliCommand.Command.Any,
  parent: readonly string[],
): Effect.Effect<SurfaceNode, SurfaceError> =>
  Effect.gen(function* commandSurfaceNode() {
    const path = [...parent, command.name]
    const metadata = Option.getOrNull(Context.getOption(command.annotations, CommandMetadata))
    const children = yield* Effect.forEach(
      command.subcommands.flatMap((group) => group.commands).filter((child) => !child.unlisted),
      (child) => nodeOf(child, path),
    )
    const params = metadata === null ? [] : yield* paramDocs(metadata.input)
    return {
      kind: metadata === null ? "group" : "command",
      name: command.name,
      path,
      summary: command.description ?? "",
      params,
      examples: command.examples,
      children,
    }
  })

const surfaceOf = (
  commands: readonly CliCommand.Command.Any[],
  globalParams: readonly Param.Any[] = [],
): Effect.Effect<Surface, SurfaceError> =>
  Effect.gen(function* commandSurface() {
    const roots = yield* Effect.forEach(
      commands.filter((command) => !command.unlisted),
      (command) => nodeOf(command, []),
    )
    const params = yield* paramDocsOf(globalParams)
    return { roots, globalParams: params }
  })

export {
  CommandMetadata,
  CommandSurface,
  type Surface,
  SurfaceError,
  type SurfaceNode,
  type SurfaceParam,
  surfaceOf,
}
