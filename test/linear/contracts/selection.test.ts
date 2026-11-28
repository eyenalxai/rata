import { responseViolations } from "@test/linear/contracts/selection"
import { describe, expect, test } from "bun:test"

describe("the selection guard", () => {
  test("reports an inline fragment as unsupported", () => {
    const document = `query ProjectById { projects { ... on Project { nodes { id } } } }`

    expect(responseViolations(document, { data: {} })).toContain(
      "The document contains a fragment spread or inline fragment, which the contract guard does not support.",
    )
  })

  test("reports a directive as unsupported", () => {
    const document = `query Issue($id: String!) { issue(id: $id) @include(if: true) { id } }`

    expect(responseViolations(document, { data: {} })).toContain(
      "The document contains a directive, which the contract guard does not support.",
    )
  })

  test("reports a block string as unsupported", () => {
    const document = `query Issue { issue(filter: { text: """body""" }) { id } }`

    expect(responseViolations(document, { data: {} })).toContain(
      "The document contains a block string, which the contract guard does not support.",
    )
  })
})
