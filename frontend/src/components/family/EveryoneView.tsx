import { useEffect, useMemo, useRef } from "react"
import { Link, useNavigate } from "@tanstack/react-router"
import { Network } from "lucide-react"
import { generationName, generationsFrom, type FamilyGraph, type FamilyPerson } from "../../lib/family"
import { FindPerson } from "./FindPerson"
import { PersonTile } from "./PersonTile"

interface Row {
  key: string
  title: string
  people: FamilyPerson[]
}

function yearSpan(people: FamilyPerson[]): string | null {
  const years = people.flatMap((p) => p.birthYear ?? [])
  if (years.length === 0) return null
  const [from, to] = [Math.min(...years), Math.max(...years)]
  return from === to ? `born ${from}` : `born ${from}–${to}`
}

/** The big picture: the whole family, one generation per row, oldest at the top. */
export function EveryoneView({
  graph,
  meId,
  relationTo,
}: {
  graph: FamilyGraph
  meId: string | null
  relationTo: (id: string) => string | null
}) {
  const navigate = useNavigate()
  const mine = useRef<HTMLElement>(null)

  const rows = useMemo<Row[]>(() => {
    const byYear = (a: FamilyPerson, b: FamilyPerson) => (a.birthYear ?? 9999) - (b.birthYear ?? 9999)
    const group = (key: (p: FamilyPerson) => number | null) => {
      const groups = new Map<number | null, FamilyPerson[]>()
      for (const p of [...graph.people.values()].sort(byYear)) {
        const k = key(p)
        groups.set(k, [...(groups.get(k) ?? []), p])
      }
      return groups
    }

    if (meId) {
      const levels = generationsFrom(graph, meId)
      const groups = group((p) => levels.get(p.id) ?? null)
      const connected = [...groups.keys()].filter((k): k is number => k !== null).sort((a, b) => b - a)
      const result = connected.map((level) => ({ key: String(level), title: generationName(level), people: groups.get(level)! }))
      const loose = groups.get(null)
      return loose ? [...result, { key: "loose", title: "Not yet connected to you", people: loose }] : result
    }

    // Without a "you" there is no "your grandparents", so go by birth year.
    const groups = group((p) => (p.birthYear ? Math.floor(p.birthYear / 25) * 25 : null))
    return [...groups].map(([start, people]) => ({
      key: String(start),
      title: start ? `${start} to ${start + 24}` : "Birth year unknown",
      people,
    }))
  }, [graph, meId])

  useEffect(() => {
    mine.current?.scrollIntoView({ block: "center" })
  }, [])

  return (
    <main className="absolute inset-0 flex flex-col pt-[4.25rem] sm:pt-20 short:max-lg:pt-[4.25rem]">
      <div className="mx-auto w-full max-w-6xl px-4 pb-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h1 className="font-serif text-2xl font-medium sm:text-3xl text-earth-900 dark:text-white">
            Everyone <span className="text-lg italic sm:text-xl">· {graph.people.size} people</span>
          </h1>
          <Link
            to="/chart"
            className="inline-flex items-center gap-2 rounded-full py-2 text-sm font-medium sm:px-3 sm:text-base text-primary-dark underline-offset-4 hover:underline dark:text-primary"
          >
            <Network className="h-5 w-5" /> Classic chart
          </Link>
        </div>
        <div className="max-w-md lg:mt-3">
          <FindPerson
            inHeader
            graph={graph}
            relationTo={relationTo}
            onSelect={(personId) => navigate({ to: "/tree/$personId", params: { personId } })}
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pb-6">
        <div className="mx-auto max-w-6xl space-y-4 px-4">
          {rows.map((row) => (
            <section
              key={row.key}
              ref={row.key === "0" && meId ? mine : undefined}
              aria-labelledby={`row-${row.key}`}
              // Lets the browser skip off-screen rows in very large trees
              className="rounded-3xl bg-white/80 px-2 py-4 sm:p-4 [contain-intrinsic-size:auto_14rem] [content-visibility:auto] dark:bg-dark-surface"
            >
              <h2 id={`row-${row.key}`} className="px-2 text-lg font-medium text-earth-900 dark:text-white">
                {row.title}
                <span className="ml-2 text-base font-normal text-earth-800 dark:text-sage-200">
                  {[`${row.people.length} ${row.people.length === 1 ? "person" : "people"}`, meId && yearSpan(row.people)].filter(Boolean).join(", ")}
                </span>
              </h2>
              <div className="mt-2 flex flex-wrap justify-center sm:justify-start">
                {row.people.map((p) => (
                  <PersonTile key={p.id} person={p} inScene={false} relation={relationTo(p.id)} />
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </main>
  )
}
