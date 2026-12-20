import { Array as Arr, Result } from "effect"

import type { SectionLookupError } from "@/domain/body/section/model"
import type { Section } from "@/domain/section"

import { parseBody, publicSection, resolveSection } from "@/domain/body/section/model"

const readSection = (body: string, heading: string): Result.Result<Section, SectionLookupError> =>
  Result.map(resolveSection(parseBody(body).sections, heading), publicSection)

const parseSections = (body: string): readonly Section[] =>
  Arr.map(parseBody(body).sections, publicSection)

export { parseSections, readSection }
