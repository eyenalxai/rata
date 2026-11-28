import { Predicate } from "effect"

type Selection =
  | { readonly kind: "field" }
  | { readonly kind: "selection"; readonly fields: ReadonlyMap<string, Selection> }

type SelectionParse = {
  readonly selection: Selection
  readonly next: number
}

const ignoredCharacters = " \t\r\n,"

const isNameCharacter = (character: string): boolean => /[_0-9A-Za-z]/u.test(character)

const skipIgnored = (document: string, start: number): number => {
  let index = start
  while (index < document.length && ignoredCharacters.includes(document[index] ?? "")) {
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
  return { name: document.slice(start, index), next: index }
}

const skipArguments = (document: string, start: number): number => {
  if (document[start] !== "(") {
    return start
  }
  let depth = 0
  let inString = false
  let index = start
  while (index < document.length) {
    const character = document[index]
    if (inString) {
      if (character === "\\") {
        index += 2
        continue
      }
      if (character === '"') {
        inString = false
      }
      index += 1
      continue
    }
    if (character === '"') {
      inString = true
    } else if (character === "(") {
      depth += 1
    } else if (character === ")") {
      depth -= 1
      if (depth === 0) {
        return index + 1
      }
    }
    index += 1
  }
  return document.length
}

const parseSelectionSet = (document: string, start: number): SelectionParse => {
  const fields = new Map<string, Selection>()
  let index = start + 1
  while (index < document.length) {
    index = skipIgnored(document, index)
    if (document[index] === "}") {
      return { selection: { kind: "selection", fields }, next: index + 1 }
    }
    const first = readName(document, index)
    if (first.name === "") {
      return { selection: { kind: "selection", fields }, next: document.length }
    }
    let key = first.name
    index = skipIgnored(document, first.next)
    if (document[index] === ":") {
      const actual = readName(document, skipIgnored(document, index + 1))
      key = first.name
      index = actual.next
    }
    index = skipArguments(document, skipIgnored(document, index))
    index = skipIgnored(document, index)
    if (document[index] === "{") {
      const nested = parseSelectionSet(document, index)
      fields.set(key, nested.selection)
      index = nested.next
    } else {
      fields.set(key, { kind: "field" })
    }
  }
  return { selection: { kind: "selection", fields }, next: index }
}

const firstSelectionSet = (document: string): number => {
  let depth = 0
  let inString = false
  let index = 0
  while (index < document.length) {
    const character = document[index]
    if (inString) {
      if (character === "\\") {
        index += 2
        continue
      }
      if (character === '"') {
        inString = false
      }
      index += 1
      continue
    }
    if (character === '"') {
      inString = true
    } else if (character === "(") {
      depth += 1
    } else if (character === ")") {
      depth -= 1
    } else if (character === "{" && depth === 0) {
      return index
    }
    index += 1
  }
  return -1
}

const rootSelection = (document: string): Selection => {
  const start = firstSelectionSet(document)
  return start === -1
    ? { kind: "selection", fields: new Map() }
    : parseSelectionSet(document, start).selection
}

const selectionViolations = (
  selection: Selection,
  value: unknown,
  path: string,
): readonly string[] => {
  if (value === null || value === undefined) {
    return []
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, index) => selectionViolations(selection, item, `${path}[${index}]`))
  }
  if (selection.kind === "field") {
    return []
  }
  if (!Predicate.isObject(value)) {
    return [`${path} is not an object.`]
  }
  return Object.entries(value).flatMap(([key, child]) => {
    const nested = selection.fields.get(key)
    if (nested === undefined) {
      return [`${path}.${key} is not selected by the document.`]
    }
    return selectionViolations(nested, child, `${path}.${key}`)
  })
}

const responseViolations = (document: string, response: unknown): readonly string[] => {
  if (!Predicate.isObject(response)) {
    return ["The response is not an object."]
  }
  return selectionViolations(rootSelection(document), response.data, "data")
}

const operationPattern = /^\s*(?:query|mutation)\s+(?<name>[_0-9A-Za-z]+)/u

const operationName = (document: string): string | undefined =>
  operationPattern.exec(document)?.groups?.name

export { operationName, responseViolations }
