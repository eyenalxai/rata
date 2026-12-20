import type { ApplyDocument, ApplyRelations } from "@/domain/apply"
import type { IssueWorkingSetFull } from "@/tracker/model"
import type { ApplyCommand } from "@/tracker/plan"
import type { IssueReader } from "@/tracker/read"
import type { IssueWriteStackShape } from "@/tracker/write/stack"

type ApplyDependencies = IssueWriteStackShape & {
  readonly reader: IssueReader["Service"]
}

type ApplyDocumentContext = {
  readonly ref: string
  readonly document: ApplyDocument
  readonly snapshot: IssueWorkingSetFull
}

type ApplyPlanOptions = {
  readonly command?: ApplyCommand | undefined
  readonly removeRelations?: boolean | undefined
  readonly snapshot?: IssueWorkingSetFull | undefined
  readonly pr?: string | undefined
}

type RelationDocument = ApplyRelations

export {
  type ApplyDependencies,
  type ApplyDocumentContext,
  type ApplyPlanOptions,
  type RelationDocument,
}
