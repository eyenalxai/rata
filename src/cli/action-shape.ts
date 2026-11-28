import { objectField, scalarField } from "@/cli/field/shape"

const writeActionShape = objectField({
  action: scalarField,
  target: scalarField,
  status: scalarField,
  changes: scalarField,
})

export { writeActionShape }
