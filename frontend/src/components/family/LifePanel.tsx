import { useMemo } from "react"
import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ChevronRight, Globe } from "lucide-react"
import { api } from "../../lib/api"
import { cn } from "../../lib/utils"
import { connectionPath, familyEventsInLife, type FamilyGraph, type FamilyPerson } from "../../lib/family"
import { getMonarch, getWorldEvents } from "../../lib/historicalContext"
import { Portrait } from "./PersonTile"

interface PersonDetails {
  bio: string | null
  birth_place_text: string | null
  death_place_text: string | null
}
interface MediaItem { id: string; s3_key: string; title: string | null }
interface Memory { id: string; body: string; author_name: string | null }
interface StoryItem { id: string; title: string; subtitle: string | null }
interface SavedEvent { id: string; title: string; event_date: string | null }

function useAbout<T>(personId: string, key: string, url: string, params?: Record<string, unknown>) {
  return useQuery<T>({
    queryKey: ["family-panel", key, personId],
    queryFn: async () => (await api.get<T>(url, { params })).data,
  }).data
}

function Heading({ children }: { children: string }) {
  return <h3 className="mb-3 font-serif text-xl font-medium text-earth-900 dark:text-white">{children}</h3>
}

interface TimelineRow {
  year: number
  text: string
  personId?: string
  kind: "life" | "family" | "world"
}

/** Everything we know about the person at the centre, told as a life. */
export function LifePanel({ graph, person, meId }: { graph: FamilyGraph; person: FamilyPerson; meId: string | null }) {
  const id = person.id
  const details = useAbout<PersonDetails>(id, "details", `/persons/${id}`)
  const photos = useAbout<MediaItem[]>(id, "photos", "/media", { person_id: id, media_type: "photo", limit: 12 })
  const memories = useAbout<Memory[]>(id, "memories", "/memories", { person_id: id })
  const stories = useAbout<StoryItem[]>(id, "stories", "/stories", { person_id: id, published: true, limit: 3 })
  const saved = useAbout<SavedEvent[]>(id, "events", "/timeline-events", { person_id: id })

  const path = useMemo(() => (meId && meId !== id ? connectionPath(graph, meId, id) : null), [graph, meId, id])

  const timeline = useMemo<TimelineRow[]>(() => {
    if (!person.birthYear) return []
    const last = person.deathYear ?? (person.isLiving ? new Date().getFullYear() : person.birthYear)
    const monarch = getMonarch(person.birthYear)
    const birthplace = details?.birth_place_text
    const rows: TimelineRow[] = [
      ...getWorldEvents(person.birthYear + 4, last, 4).map((e) => ({ year: e.year, text: e.event, kind: "world" as const })),
      ...familyEventsInLife(graph, id).map((e) => ({ ...e, kind: "family" as const })),
      ...(saved ?? []).flatMap((e) =>
        e.event_date ? [{ year: parseInt(e.event_date, 10), text: e.title, kind: "life" as const }] : [],
      ),
    ].sort((a, b) => a.year - b.year)
    rows.unshift({
      year: person.birthYear,
      kind: "life",
      text: `Born${birthplace ? ` in ${birthplace}` : ""}${monarch ? `, in the reign of ${monarch}` : ""}`,
    })
    if (person.deathYear) {
      const place = details?.death_place_text
      rows.push({ year: person.deathYear, kind: "life", text: `Died${place ? ` in ${place}` : ""}` })
    }
    return rows
  }, [graph, id, person, details, saved])

  return (
    <aside aria-label={`About ${person.fullName}`} className="space-y-8 px-5 py-6 text-base text-earth-800 dark:text-dark-text">
      {path && path.length > 2 && (
        <section>
          <Heading>How you're connected</Heading>
          <ol className="flex flex-wrap items-center gap-y-2">
            {path.map((pid, i) => {
              const p = graph.people.get(pid)!
              return (
                <li key={pid} className="flex items-center">
                  {i > 0 && <ChevronRight aria-hidden className="h-4 w-4 shrink-0 opacity-50" />}
                  <Link
                    to="/tree/$personId"
                    params={{ personId: pid }}
                    className={cn(
                      "flex items-center gap-1.5 rounded-full py-1 pl-1 pr-2 text-sm hover:bg-sage-100 dark:hover:bg-white/10",
                      pid === id && "font-semibold",
                    )}
                  >
                    <Portrait person={p} size="xs" className="h-8 w-8 border-2 text-xs" />
                    {i === 0 ? "You" : p.firstName}
                  </Link>
                </li>
              )
            })}
          </ol>
        </section>
      )}

      {details?.bio && (
        <blockquote className="border-l-4 border-primary-dark pl-4 font-serif text-lg italic leading-relaxed dark:border-primary">
          {details.bio}
        </blockquote>
      )}

      {stories && stories.length > 0 && (
        <section>
          <Heading>Stories</Heading>
          <ul className="space-y-2">
            {stories.map((s) => (
              <li key={s.id}>
                <Link
                  to="/person/$personId/story"
                  params={{ personId: id }}
                  className="block rounded-xl bg-sage-50 p-4 hover:bg-sage-100 dark:bg-white/5 dark:hover:bg-white/10"
                >
                  <span className="block font-medium text-earth-900 dark:text-white">{s.title}</span>
                  {s.subtitle && <span className="text-sm">{s.subtitle}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {photos && photos.length > 0 && (
        <section>
          <Heading>Photographs</Heading>
          <div className="grid grid-cols-3 gap-2">
            {photos.map((m) => (
              <Link key={m.id} to="/person/$personId" params={{ personId: id }} className="aspect-square overflow-hidden rounded-lg">
                <img
                  src={`/media/${m.s3_key}`}
                  alt={m.title ?? `Photo of ${person.fullName}`}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform hover:scale-105 motion-reduce:transition-none"
                />
              </Link>
            ))}
          </div>
        </section>
      )}

      {timeline.length > 0 && (
        <section>
          <Heading>{person.isLiving ? "Life so far" : "A life in years"}</Heading>
          <ol className="relative space-y-4 before:absolute before:bottom-2 before:left-[3.9rem] before:top-2 before:w-0.5 before:bg-sage-200 dark:before:bg-white/15">
            {timeline.map((row, i) => (
              <li key={i} className="flex gap-3">
                <span className="w-12 shrink-0 text-right font-medium tabular-nums text-earth-900 dark:text-white">{row.year}</span>
                <span
                  aria-hidden
                  className={cn(
                    "relative mt-1.5 h-3 w-3 shrink-0 rounded-full border-2 border-white dark:border-dark-surface",
                    row.kind === "life" ? "bg-primary-dark dark:bg-primary" : row.kind === "family" ? "bg-[#b08d57]" : "bg-sage-300",
                  )}
                />
                <span className={cn("min-w-0", row.kind === "world" && "text-sm italic")}>
                  {row.kind === "world" && <Globe aria-label="In the world" className="mr-1 inline h-3.5 w-3.5 align-[-2px]" />}
                  {row.personId ? (
                    <Link to="/tree/$personId" params={{ personId: row.personId }} className="underline decoration-sage-300 underline-offset-4 hover:decoration-2">
                      {row.text}
                    </Link>
                  ) : (
                    row.text
                  )}
                  {row.kind !== "world" && row.year > person.birthYear! && (
                    <span className="whitespace-nowrap text-sm"> · aged about {row.year - person.birthYear!}</span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      <section>
        <Heading>Memories</Heading>
        {memories && memories.length > 0 && (
          <ul className="mb-3 space-y-3">
            {memories.slice(0, 3).map((m) => (
              <li key={m.id} className="rounded-xl bg-[#fbf5e6] p-4 font-serif text-lg leading-relaxed text-earth-900 dark:bg-white/10 dark:text-dark-text">
                “{m.body}”
                {m.author_name && <span className="mt-1 block font-display text-sm">{m.author_name}</span>}
              </li>
            ))}
          </ul>
        )}
        <Link to="/person/$personId" params={{ personId: id }} className="font-medium text-primary-dark underline underline-offset-4 dark:text-primary">
          {memories?.length ? "Read more or add your own" : `Be the first to share a memory of ${person.firstName}`}
        </Link>
      </section>
    </aside>
  )
}
