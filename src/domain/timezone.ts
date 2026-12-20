import { Option, String as Str } from "effect"

const machineTimezone = (): Option.Option<string> => {
  const zone: unknown = Intl.DateTimeFormat().resolvedOptions().timeZone
  if (typeof zone !== "string") {
    return Option.none()
  }
  const trimmed = Str.trim(zone)
  return trimmed === "" ? Option.none() : Option.some(trimmed)
}

export { machineTimezone }
