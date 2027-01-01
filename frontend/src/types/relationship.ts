export interface Relationship {
  id: string
  personId: string
  relatedPersonId: string
  relationship: "parent_child" | "spouse"
  marriageDate: string | null
  marriageDateApprox: boolean
  divorceDate: string | null
  marriagePlaceText: string | null
  notes: string | null
}
