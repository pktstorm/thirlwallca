import { useMemo, type ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { BookOpen, Plus, UserCheck } from "lucide-react"
import {
  childGroups, childrenOf, formatYears, parentsOf, siblingsOf, spousesOf,
  type FamilyGraph, type FamilyPerson,
} from "../../lib/family"
import { cn } from "../../lib/utils"
import type { RelationshipType } from "../tree/AddMemberModal"
import { Portrait, PersonTile } from "./PersonTile"
import { SceneMotion, type Branch } from "./SceneMotion"

interface FamilySceneProps {
  graph: FamilyGraph
  person: FamilyPerson
  relationTo: (id: string) => string | null
  /** Present for editors: open the add form with this relationship filled in */
  onAdd?: (relationship: RelationshipType) => void
  /** Present when the account isn't linked to anyone yet */
  onThisIsMe?: () => void
}

function RowLabel({ children, anchor, className }: { children: ReactNode; anchor?: string; className?: string }) {
  return (
    <h2
      data-anchor={anchor}
      className={cn(
        "scene-text mx-auto w-fit rounded-full bg-white/75 px-3 py-1 text-sm font-medium text-earth-800 dark:bg-black/40 dark:text-sage-100",
        className,
      )}
    >
      {children}
    </h2>
  )
}

function AddSlot({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="flex w-28 flex-col items-center rounded-2xl p-2 text-sm font-medium text-earth-800 transition-colors hover:bg-white/60 dark:text-sage-100 dark:hover:bg-white/10"
    >
      <span className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-dashed border-earth-800/40 dark:border-sage-200/50">
        <Plus className="h-6 w-6" />
      </span>
      <span className="mt-2">{label}</span>
    </button>
  )
}

/** With two groups in the row there's room to sit the label between them instead of above. */
const BETWEEN = "sm:absolute sm:inset-x-0 sm:top-8"

const plural = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`)

/** One person and everyone close to them. Older above, younger below. */
export function FamilyScene({ graph, person, relationTo, onAdd, onThisIsMe }: FamilySceneProps) {
  const id = person.id
  const parents = parentsOf(graph, id)
  const siblings = siblingsOf(graph, id)
  const partners = spousesOf(graph, id)
  const groups = childGroups(graph, id)
  const beside = [
    { label: "Married to", ids: partners },
    // The other parent of their children, where no marriage is recorded
    { label: "Had children with", ids: groups.flatMap((g) => (g.partnerId && !partners.includes(g.partnerId) ? [g.partnerId] : [])) },
  ].filter(({ ids }) => ids.length > 0)
  const get = (pid: string) => graph.people.get(pid)!
  const grandparents = parents.map((parent) => ({ parent, ids: parentsOf(graph, parent) }))
  const hasGrandparents = grandparents.some((g) => g.ids.length > 0)

  const branches = useMemo<Branch[]>(() => {
    const above = parentsOf(graph, id)
    return [
      ...above.flatMap((p) => parentsOf(graph, p).map((gp) => ({ from: gp, to: p, weight: 3 }))),
      ...above.map((p) => ({ from: p, to: id, weight: 6 })),
      ...spousesOf(graph, id).map((s) => ({ from: id, to: s, weight: 4, sideways: true })),
      ...childGroups(graph, id).map((_, i) => ({ from: id, to: `children-${i}`, weight: 5 })),
    ]
  }, [graph, id])

  const age = person.birthYear && person.deathYear ? person.deathYear - person.birthYear : null
  const relation = relationTo(id)

  const childHint = (pid: string) => {
    const n = childrenOf(graph, pid).length
    return n > 0 ? plural(n, "child", "children") : null
  }
  const olderHint = (pid: string) => (parentsOf(graph, pid).length > 0 ? "↑ Further back" : null)

  return (
    <SceneMotion focusId={id} branches={branches}>
      <div className="mx-auto flex max-w-5xl flex-col gap-6 px-3 pb-6 pt-3 sm:gap-8">
        {/* Grandparents, each couple above their own child */}
        {hasGrandparents && (
          <section aria-label="Grandparents" className="relative flex flex-col gap-2">
            <RowLabel className={cn(parents.length === 2 && BETWEEN)}>Grandparents</RowLabel>
            <div className="-mx-2 flex justify-center sm:mx-0 sm:gap-32">
              {grandparents.map(({ parent, ids }) => (
                <div key={parent} className="flex min-w-0 justify-center short:w-60 sm:w-60">
                  {ids.map((gp) => (
                    <PersonTile key={gp} person={get(gp)} relation={relationTo(gp)} hint={olderHint(gp)} tight />
                  ))}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Parents */}
        {(parents.length > 0 || onAdd) && (
          <section aria-label="Parents" className="relative flex flex-col gap-2">
            {parents.length > 0 && <RowLabel className={cn(parents.length === 2 && BETWEEN)}>Parents</RowLabel>}
            <div className="flex flex-wrap justify-center gap-4 sm:gap-44">
              {parents.map((p) => (
                <PersonTile key={p} person={get(p)} size="md" relation={relationTo(p)} />
              ))}
              {onAdd && parents.length < 2 && <AddSlot label="Add a parent" onClick={() => onAdd("parent")} />}
            </div>
          </section>
        )}

        {/* The person, with brothers and sisters on one side and partners on the other */}
        <div className="grid items-center gap-8 lg:grid-cols-[1fr_auto_1fr]">
          <div
            data-focus
            data-out={id}
            className="mx-auto w-full max-w-sm rounded-3xl bg-white/85 px-5 py-4 text-center short:max-lg:flex short:max-lg:max-w-xl short:max-lg:items-center short:max-lg:gap-5 sm:px-6 shadow-xl ring-1 ring-black/5 backdrop-blur-sm lg:col-start-2 lg:row-start-1 lg:w-80 dark:bg-dark-card/90 dark:ring-white/10"
          >
            <Portrait person={person} size="xl" scenePid={id} className="mx-auto short:max-lg:mx-0" />
            <div className="scene-text min-w-0 flex-1">
              <h1 tabIndex={-1} className="mt-2 text-balance font-serif text-2xl sm:text-3xl short:mt-0 short:text-2xl font-medium leading-tight text-earth-900 outline-none dark:text-white">
                {person.fullName}
              </h1>
              {person.maidenName && <p className="text-base italic text-earth-800 dark:text-sage-200">née {person.maidenName}</p>}
              <p className="mt-1 text-base text-earth-800 dark:text-sage-100">
                {formatYears(person)}
                {age !== null && age >= 0 && ` · lived about ${age} years`}
              </p>
              {person.occupation && <p className="text-base text-earth-800 dark:text-sage-100">{person.occupation}</p>}
              {relation && (
                <p className="mx-auto mt-2 w-fit rounded-full bg-primary-dark px-4 py-1 text-base font-medium text-white dark:bg-primary dark:text-earth-900">
                  {relation}
                </p>
              )}
              <div className="mt-3 flex flex-wrap justify-center gap-2 text-sm font-medium">
                <Link
                  to="/person/$personId"
                  params={{ personId: id }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-sage-300 px-4 py-2 text-earth-900 transition-colors hover:bg-sage-100 dark:border-dark-text-muted dark:text-dark-text dark:hover:bg-dark-surface"
                >
                  <BookOpen className="h-4 w-4" /> Full profile
                </Link>
                {onThisIsMe && (
                  <button
                    onClick={onThisIsMe}
                    className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-earth-900 hover:bg-primary-dark hover:text-white"
                  >
                    <UserCheck className="h-4 w-4" /> This is me
                  </button>
                )}
                {onAdd && (
                  <button
                    onClick={() => onAdd("child")}
                    className="inline-flex items-center gap-1.5 rounded-full border border-sage-300 px-4 py-2 text-earth-900 transition-colors hover:bg-sage-100 dark:border-dark-text-muted dark:text-dark-text dark:hover:bg-dark-surface"
                  >
                    <Plus className="h-4 w-4" /> Add relative
                  </button>
                )}
              </div>
            </div>
          </div>

          {beside.length > 0 && (
            <div className="flex flex-col items-center gap-4 lg:col-start-3 lg:row-start-1 lg:items-start lg:pl-6">
              {beside.map(({ label, ids }) => (
                <section key={label} aria-label={label} className="flex flex-col gap-2">
                  <RowLabel>{label}</RowLabel>
                  <div className="flex flex-wrap justify-center lg:flex-col lg:items-center">
                    {ids.map((p) => (
                      <PersonTile key={p} person={get(p)} size="md" relation={relationTo(p)} />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}

          {siblings.length > 0 && (
            <section aria-label="Brothers and sisters" className="order-last flex flex-col gap-2 lg:order-none lg:col-start-1 lg:row-start-1">
              <RowLabel>Brothers &amp; sisters</RowLabel>
              <div className="flex flex-wrap justify-center">
                {siblings.map((s) => (
                  <PersonTile key={s} person={get(s)} relation={relationTo(s)} hint={childHint(s)} />
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Children, grouped by their other parent */}
        {groups.length > 0 && (
          <div className="flex flex-wrap justify-center gap-x-12 gap-y-8">
            {groups.map(({ partnerId, childIds }, i) => (
              <section key={partnerId ?? "unknown"} aria-label="Children" className="flex max-w-3xl flex-col gap-2">
                <RowLabel anchor={`children-${i}`}>
                  {plural(childIds.length, "child", "children")}
                  {partnerId && ` with ${get(partnerId).firstName}`}
                </RowLabel>
                <div className="flex flex-wrap justify-center">
                  {childIds.map((c) => (
                    <PersonTile key={c} person={get(c)} relation={relationTo(c)} hint={childHint(c)} />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </SceneMotion>
  )
}
