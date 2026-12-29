import { useMemo } from "react"
import { useNavigate } from "@tanstack/react-router"
import { childrenOf, type FamilyGraph, type FamilyPerson } from "../../lib/family"
import { eraFor } from "./era"
import { FindPerson } from "./FindPerson"
import { Landscape } from "./Landscape"
import { PersonTile } from "./PersonTile"

function bestBy(people: FamilyPerson[], score: (p: FamilyPerson) => number): FamilyPerson | undefined {
  return people.reduce<FamilyPerson | undefined>(
    (best, p) => (score(p) > (best ? score(best) : -Infinity) ? p : best),
    undefined,
  )
}

/** First visit, before the account is linked to anyone: somewhere to begin. */
export function StartPicker({ graph }: { graph: FamilyGraph }) {
  const navigate = useNavigate()

  const suggestions = useMemo(() => {
    const withFamily = [...graph.people.values()].filter((p) => childrenOf(graph, p.id).length > 0)
    const picks = [
      { label: "Where it begins", person: bestBy(withFamily, (p) => (p.birthYear ? -p.birthYear : -Infinity)) },
      { label: "The biggest family", person: bestBy(withFamily, (p) => childrenOf(graph, p.id).length) },
      { label: "The longest life", person: bestBy(withFamily, (p) => (p.birthYear && p.deathYear ? p.deathYear - p.birthYear : -Infinity)) },
    ]
    const seen = new Set<string>()
    return picks.filter((s): s is { label: string; person: FamilyPerson } => {
      if (!s.person || seen.has(s.person.id)) return false
      seen.add(s.person.id)
      return true
    })
  }, [graph])

  return (
    <>
      <Landscape era={eraFor(1980)} generation={0} />
      <main className="absolute inset-0 overflow-y-auto px-4 pb-28 pt-28 sm:pt-32">
        <div className="mx-auto max-w-xl text-center">
          <h1 className="text-balance font-serif text-4xl font-medium text-earth-900 sm:text-5xl dark:text-white">Let's find you in the family</h1>
          <p className="mx-auto mt-3 max-w-md text-lg text-earth-800 dark:text-sage-100">
            Type your name, or a parent's or grandparent's. When you find yourself, choose “This is me” and we'll show how
            everyone is related to you.
          </p>
          <div className="relative z-10 mt-6">
            <FindPerson
              graph={graph}
              placeholder="Your name, or a relative's"
              onSelect={(personId) => navigate({ to: "/tree/$personId", params: { personId } })}
            />
          </div>
          <h2 className="mt-12 text-lg font-medium text-earth-900 dark:text-white">Or just start exploring</h2>
          <div className="mt-4 flex flex-wrap justify-center gap-4">
            {suggestions.map(({ label, person }) => (
              <div key={person.id} className="rounded-3xl bg-white/80 p-3 shadow-md dark:bg-dark-card/90">
                <p className="mb-1 font-serif text-lg italic text-earth-900 dark:text-white">{label}</p>
                <PersonTile person={person} size="md" inScene={false} />
              </div>
            ))}
          </div>
        </div>
      </main>
    </>
  )
}
