import { Array as Arr, Predicate, Record as Rec, String as Str } from "effect"

type Selection =
  | { readonly kind: "field" }
  | { readonly kind: "selection"; readonly fields: ReadonlyMap<string, Selection> }

type SelectionParse = {
  readonly selection: Selection
  readonly next: number
}

type SelectionRoot = {
  readonly selection: Selection
  readonly violations: readonly string[]
}

type ScanState = {
  readonly character: string
  readonly index: number
}

const ignoredCharacters = " \t\r\n,"

const isNameCharacter = (character: string): boolean => /[_0-9A-Za-z]/u.test(character)

const skipIgnored = (document: string, start: number): number => {
  let index = start
  while (index < document.length && Str.includes(document[index] ?? "")(ignoredCharacters)) {
    index += 1
  }
  return index
}

const readName = (
  document: string,
  start: number,
): { readonly name: string; readonly next: number } => {
  let index = start
  while (index < document.length && isNameCharacter(document[index] ?? "")) {
    index += 1
  }
  return { name: Str.slice(start, index)(document), next: index }
}

const skipString = (document: string, start: number): number => {
  let index = start + 1
  while (index < document.length) {
    const character = document[index]
    if (character === "\\") {
      index += 2
      continue
    }
    if (character === '"') {
      return index + 1
    }
    index += 1
  }
  return document.length
}

const scan = <A>(
  document: string,
  start: number,
  visit: (state: ScanState) => A | null,
): A | null => {
  let index = start
  while (index < document.length) {
    const character = document[index] ?? ""
    if (character === '"') {
      index = skipString(document, index)
      continue
    }
    const result = visit({ character, index })
    if (result !== null) {
      return result
    }
    index += 1
  }
  return null
}

const firstSelectionSet = (document: string): number | null => {
  let depth = 0
  return scan(document, 0, ({ character, index }) => {
    if (character === "(") {
      depth += 1
    } else if (character === ")") {
      depth -= 1
    } else if (character === "{" && depth === 0) {
      return index
    }
    return null
  })
}

const skipArguments = (document: string, start: number): number => {
  if (document[start] !== "(") {
    return start
  }
  let depth = 0
  return (
    scan(document, start, ({ character, index }) => {
      if (character === "(") {
        depth += 1
      } else if (character === ")") {
        depth -= 1
        if (depth === 0) {
          return index + 1
        }
      }
      return null
    }) ?? document.length
  )
}

const unsupportedConstruct = (document: string): string | null => {
  if (Str.includes('"""')(document)) {
    return "The document contains a block string, which the contract guard does not support."
  }
  return scan(document, 0, ({ character, index }) => {
    if (Str.startsWith("...", index)(document)) {
      return "The document contains a fragment spread or inline fragment, which the contract guard does not support."
    }
    if (character === "@") {
      return "The document contains a directive, which the contract guard does not support."
    }
    if (character === "#") {
      return "The document contains a comment, which the contract guard does not support."
    }
    return null
  })
}

const parseSelectionSet = (
  document: string,
  start: number,
  violations: string[],
): SelectionParse => {
  const fields = new Map<string, Selection>()
  let index = start + 1
  while (index < document.length) {
    index = skipIgnored(document, index)
    if (document[index] === "}") {
      return { selection: { kind: "selection", fields }, next: index + 1 }
    }
    const name = readName(document, index)
    if (name.name === "") {
      violations.push(`The document has an unexpected character at index ${index}.`)
      return { selection: { kind: "selection", fields }, next: document.length }
    }
    const afterName = skipIgnored(document, name.next)
    let field = name
    if (document[afterName] === ":") {
      field = readName(document, skipIgnored(document, afterName + 1))
      if (field.name === "") {
        violations.push(`The document has an empty alias target at index ${afterName}.`)
        return { selection: { kind: "selection", fields }, next: document.length }
      }
    }
    const key = name.name
    index = skipArguments(document, skipIgnored(document, field.next))
    index = skipIgnored(document, index)
    if (document[index] === "{") {
      const nested = parseSelectionSet(document, index, violations)
      fields.set(key, nested.selection)
      index = nested.next
    } else {
      fields.set(key, { kind: "field" })
    }
  }
  violations.push("The document has an unclosed selection set.")
  return { selection: { kind: "selection", fields }, next: index }
}

const rootSelection = (document: string): SelectionRoot => {
  const start = firstSelectionSet(document)
  if (start === null) {
    return {
      selection: { kind: "selection", fields: new Map() },
      violations: ["The document has no selection set."],
    }
  }
  const violations: string[] = []
  const parsed = parseSelectionSet(document, start, violations)
  return { selection: parsed.selection, violations }
}

const selectionViolations = (
  selection: Selection,
  value: unknown,
  path: string,
): readonly string[] => {
  if (value === null || value === undefined) {
    return []
  }
  if (Arr.isArray(value)) {
    return Arr.flatMap(value, (item, index) =>
      selectionViolations(selection, item, `${path}[${index}]`),
    )
  }
  if (selection.kind === "field") {
    return []
  }
  if (!Predicate.isObject(value)) {
    return [`${path} is not an object.`]
  }
  return Arr.flatMap(Rec.toEntries(value), ([key, child]) => {
    const nested = selection.fields.get(key)
    if (nested === undefined) {
      return [`${path}.${key} is not selected by the document.`]
    }
    return selectionViolations(nested, child, `${path}.${key}`)
  })
}

const responseViolations = (document: string, response: unknown): readonly string[] => {
  const unsupported = unsupportedConstruct(document)
  if (unsupported !== null) {
    return [unsupported]
  }
  const root = rootSelection(document)
  if (root.violations.length > 0) {
    return root.violations
  }
  if (!Predicate.isObject(response)) {
    return ["The response is not an object."]
  }
  return selectionViolations(root.selection, response.data, "data")
}

const operationPattern = /^\s*(?:query|mutation)\s+(?<name>[_0-9A-Za-z]+)/u

const operationName = (document: string): string | undefined =>
  operationPattern.exec(document)?.groups?.name

export { operationName, responseViolations }
