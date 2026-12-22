import { Option, String as Str } from "effect"
import { createHash } from "node:crypto"

import type { CommentId, IssueId } from "@/domain/id"

import { canonicalUuid, commentId } from "@/domain/id"

// Linear accepts a client id only as a UUIDv4: RFC 4122 fixes version 4 and variant 10xx.
const withVersionNibble = (hex: string): string =>
  `${Str.slice(0, 12)(hex)}4${Str.slice(13, 16)(hex)}`

const withVariantNibble = (hex: string): string => {
  const nibble = Number.parseInt(
    Option.getOrElse(Str.charAt(16)(hex), () => ""),
    16,
  )
  const variant = ((nibble % 4) + 8).toString(16)
  return `${variant}${Str.slice(17, 32)(hex)}`
}

const dedupeCommentId = (issueId: IssueId, key: string): CommentId => {
  const hex = createHash("sha256")
    .update(`${canonicalUuid(issueId)}\0${key}`)
    .digest("hex")
  const versioned = withVersionNibble(hex)
  const tail = withVariantNibble(hex)
  return commentId(
    `${Str.slice(0, 8)(versioned)}-${Str.slice(8, 12)(versioned)}-${Str.slice(12, 16)(versioned)}-${Str.slice(0, 4)(tail)}-${Str.slice(4, 16)(tail)}`,
  )
}

export { dedupeCommentId }
