import { useMemo, useState } from "react"
import { Link } from "@tanstack/react-router"
import { useQuery } from "@tanstack/react-query"
import { Heart, Plus, Edit } from "lucide-react"
import type { Person } from "../../types/person"
import type { Relationship } from "../../types/relationship"
import { api } from "../../lib/api"
import { EditRelationshipModal } from "./EditRelationshipModal"

interface GroupedRelationships {
  parents: { relationship: Relationship; person: Person }[]
  spouses: { relationship: Relationship; person: Person }[]
  children: { relationship: Relationship; person: Person }[]
}

interface FamilyMiniTreeProps {
  personId: string
  person: Person
  grouped: GroupedRelationships
  canEdit: boolean
  onAddRelationship: () => void
}

function getInitials(firstName: string, lastName: string): string {
  return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase()
}

function genderBg(gender: string): string {
  switch (gender) {
    case "female": return "bg-pink-100 dark:bg-pink-900/30 text-pink-700 dark:text-pink-300"
    case "male": return "bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300"
    default: return "bg-sage-100 dark:bg-dark-surface text-sage-600 dark:text-dark-text-muted"
  }
}

function MiniNode({ person, isCurrent, size = "md" }: { person: Person; isCurrent?: boolean; size?: "sm" | "md" }) {
  const w = size === "sm" ? "w-12 h-12" : "w-14 h-14"
  const textSize = size === "sm" ? "text-xs" : "text-xs"
  const avatarSize = size === "sm" ? "w-7 h-7 text-xs" : "w-8 h-8 text-xs"

  return (
    <Link
      to="/person/$personId"
      params={{ personId: person.id }}
      className={`flex flex-col items-center gap-1 group ${isCurrent ? "pointer-events-none" : ""}`}
    >
      <div className={`${w} rounded-xl flex flex-col items-center justify-center gap-0.5 transition-all ${
        isCurrent
          ? "bg-primary/10 border-2 border-primary shadow-sm"
          : "bg-white dark:bg-dark-card border border-sage-200 dark:border-dark-border group-hover:border-primary/40 group-hover:shadow-md"
      }`}>
        {person.profilePhotoUrl ? (
          <img src={person.profilePhotoUrl} alt="" className={`${avatarSize} rounded-full object-cover`} />
        ) : (
          <div className={`${avatarSize} rounded-full flex items-center justify-center font-bold ${genderBg(person.gender)}`}>
            {getInitials(person.firstName, person.lastName)}
          </div>
        )}
      </div>
      <span className={`${textSize} font-medium text-center leading-tight max-w-24 [overflow-wrap:break-word] ${
        isCurrent ? "text-primary-dark dark:text-primary" : "text-earth-900 dark:text-dark-text group-hover:text-primary-dark dark:group-hover:text-primary"
      }`}>
        {person.firstName} {person.lastName}
      </span>
    </Link>
  )
}

interface SpouseRelApi {
  id: string
  person_id: string
  related_person_id: string
  relationship: string
}

export function FamilyMiniTree({ personId, person, grouped, canEdit, onAddRelationship }: FamilyMiniTreeProps) {
  const [editingRel, setEditingRel] = useState<{ relationship: Relationship; person: Person } | null>(null)
  const hasParents = grouped.parents.length > 0
  const hasSpouses = grouped.spouses.length > 0
  const hasChildren = grouped.children.length > 0
  const isEmpty = !hasParents && !hasSpouses && !hasChildren

  // For each spouse, fetch THEIR relationships to find which children they share
  const spouseIds = grouped.spouses.map((s) => s.person.id)
  const { data: spouseRelationships } = useQuery<Record<string, string[]>>({
    queryKey: ["spouse-children", personId, spouseIds],
    queryFn: async () => {
      const result: Record<string, string[]> = {}
      for (const spId of spouseIds) {
        const res = await api.get<SpouseRelApi[]>("/relationships", { params: { person_id: spId } })
        // Find children: person_id = child, related_person_id = spouse (spouse is parent)
        const childIds = res.data
          .filter((r) => r.relationship === "parent_child" && r.related_person_id === spId)
          .map((r) => r.person_id)
        result[spId] = childIds
      }
      return result
    },
    enabled: hasSpouses && hasChildren,
    staleTime: 300_000,
  })

  // Group children by co-parent spouse
  const childrenBySpouse = useMemo(() => {
    if (!hasChildren) return []

    const groups: { spouse: Person | null; children: Person[] }[] = []
    const assignedChildren = new Set<string>()

    if (spouseRelationships) {
      for (const sp of grouped.spouses) {
        const spouseChildIds = new Set(spouseRelationships[sp.person.id] ?? [])
        const shared: Person[] = []
        for (const { person: child } of grouped.children) {
          if (spouseChildIds.has(child.id)) {
            shared.push(child)
            assignedChildren.add(child.id)
          }
        }
        if (shared.length > 0) {
          groups.push({ spouse: sp.person, children: shared })
        }
      }
    }

    // Remaining children not shared with any spouse
    const soloChildren: Person[] = []
    for (const { person: child } of grouped.children) {
      if (!assignedChildren.has(child.id)) {
        soloChildren.push(child)
      }
    }
    if (soloChildren.length > 0) {
      groups.push({ spouse: null, children: soloChildren })
    }

    return groups
  }, [grouped, spouseRelationships, hasChildren])

  if (isEmpty) {
    return (
      <div className="bg-white/70 dark:bg-dark-card/70 backdrop-blur-sm border border-sage-200 dark:border-dark-border rounded-xl p-6 text-center">
        <p className="text-sage-400 dark:text-dark-text-muted text-sm mb-3">No family connections recorded yet.</p>
        {canEdit && (
          <button onClick={onAddRelationship}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-primary-dark dark:text-primary hover:text-primary-dark dark:hover:text-primary transition-colors">
            <Plus className="h-3.5 w-3.5" /> Add Relationship
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="bg-white/70 dark:bg-dark-card/70 backdrop-blur-sm border border-sage-200 dark:border-dark-border rounded-xl p-5 overflow-x-auto">
      <div className="flex flex-col items-center gap-3 min-w-fit">
        {/* Parents row */}
        {hasParents && (
          <>
            <div className="flex items-start gap-3">
              {grouped.parents.map(({ person: p }) => (
                <MiniNode key={p.id} person={p} />
              ))}
            </div>
            <div className="w-px h-4 bg-sage-200 dark:bg-dark-border" />
          </>
        )}

        {/* Current person */}
        <MiniNode person={person} isCurrent />

        {/* Children grouped by co-parent */}
        {childrenBySpouse.map((group, i) => (
          <div key={i} className="flex flex-col items-center gap-2 w-full">
            <div className="w-px h-3 bg-sage-200 dark:bg-dark-border" />

            {group.spouse ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-sage-400 dark:text-dark-text-muted">with</span>
                <div className="flex items-center gap-0.5">
                  <Heart className="h-3 w-3 text-pink-300" />
                </div>
                <MiniNode person={group.spouse} size="sm" />
                {canEdit && (() => {
                  const spouseRel = grouped.spouses.find((s) => s.person.id === group.spouse!.id)
                  return spouseRel ? (
                    <button onClick={() => setEditingRel(spouseRel)}
                      className="p-1 text-sage-400 hover:text-primary-dark dark:hover:text-primary transition-colors" title="Edit marriage details">
                      <Edit className="h-3 w-3" />
                    </button>
                  ) : null
                })()}
              </div>
            ) : hasSpouses ? (
              <p className="text-xs text-sage-400 dark:text-dark-text-muted italic">From a previous relationship</p>
            ) : null}

            <div className="w-px h-2 bg-sage-200 dark:bg-dark-border" />

            <div className="flex items-start gap-3 flex-wrap justify-center">
              {group.children.map((c) => (
                <MiniNode key={c.id} person={c} size="sm" />
              ))}
            </div>
          </div>
        ))}

        {/* Spouses with no children shown as simple connection */}
        {grouped.spouses
          .filter((sp) => !childrenBySpouse.some((g) => g.spouse?.id === sp.person.id))
          .map((spouseEntry) => (
            <div key={spouseEntry.person.id} className="flex items-center gap-2 mt-1">
              <div className="flex items-center gap-0.5">
                <div className="w-3 h-px bg-sage-300 dark:bg-dark-border" />
                <Heart className="h-3 w-3 text-pink-300" />
                <div className="w-3 h-px bg-sage-300 dark:bg-dark-border" />
              </div>
              <MiniNode person={spouseEntry.person} size="sm" />
              {canEdit && (
                <button onClick={() => setEditingRel(spouseEntry)}
                  className="p-1 text-sage-400 hover:text-primary-dark dark:hover:text-primary transition-colors" title="Edit marriage details">
                  <Edit className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
      </div>

      {canEdit && (
        <div className="flex justify-center mt-4 pt-3 border-t border-sage-100 dark:border-dark-border">
          <button onClick={onAddRelationship}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-primary-dark dark:text-primary hover:text-primary-dark dark:hover:text-primary transition-colors">
            <Plus className="h-3.5 w-3.5" /> Add Relationship
          </button>
        </div>
      )}

      {editingRel && (
        <EditRelationshipModal
          open={!!editingRel}
          onClose={() => setEditingRel(null)}
          relationship={editingRel.relationship}
          otherPerson={editingRel.person}
          personId={personId}
        />
      )}
    </div>
  )
}
