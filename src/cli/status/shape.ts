import { arrayField, objectField, scalarField } from "@/cli/field/shape"

const defaultsShape = objectField({
  assignee: scalarField,
  labels: arrayField(scalarField),
  priority: scalarField,
})

const stateShape = objectField({
  id: scalarField,
  name: scalarField,
  type: scalarField,
  position: scalarField,
})

const labelShape = objectField({
  id: scalarField,
  name: scalarField,
  color: scalarField,
  scope: scalarField,
})

const cacheShape = objectField({
  ageSeconds: scalarField,
  fetchedAt: scalarField,
})

const teamDetailShape = objectField({
  timezone: scalarField,
  members: arrayField(
    objectField({
      id: scalarField,
      name: scalarField,
      displayName: scalarField,
      email: scalarField,
    }),
  ),
  priorities: arrayField(
    objectField({
      priority: scalarField,
      label: scalarField,
    }),
  ),
})

const statusFields = {
  repository: objectField({
    root: scalarField,
    linked: scalarField,
  }),
  workspace: objectField({
    name: scalarField,
    keySource: scalarField,
  }),
  viewer: objectField({
    id: scalarField,
    name: scalarField,
    displayName: scalarField,
    email: scalarField,
    organization: objectField({
      id: scalarField,
      name: scalarField,
      urlKey: scalarField,
    }),
  }),
  team: objectField({
    id: scalarField,
    key: scalarField,
    name: scalarField,
  }),
  project: scalarField,
  defaults: defaultsShape,
  states: arrayField(stateShape),
  labels: arrayField(labelShape),
  cache: cacheShape,
  warning: scalarField,
} as const

const statusShape = objectField(statusFields)

const statusFullShape = objectField({
  ...statusFields,
  teamDetail: teamDetailShape,
})

export { statusFullShape, statusShape }
