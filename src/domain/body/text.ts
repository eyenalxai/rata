import { String as Str } from "effect"

const normalizeLineEndings = (text: string): string => Str.replaceAll(/\r\n?/gu, "\n")(text)

export { normalizeLineEndings }
