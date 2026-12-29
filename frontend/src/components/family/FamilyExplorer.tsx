import { useCallback, useEffect, useRef, useState } from "react"
import { Link, useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, History, House, Pause, Play, SkipForward, Users, X } from "lucide-react"
import { api } from "../../lib/api"
import { formatYears, generationsFrom, longestAncestorLine } from "../../lib/family"
import { useAuthStore } from "../../stores/authStore"
import { AddMemberModal, type RelationshipType } from "../tree/AddMemberModal"
import { eraFor } from "./era"
import { FamilyError, FamilyLoading, FamilyMessage, FamilyShell } from "./FamilyShell"
import { FamilyScene } from "./FamilyScene"
import { FindPerson } from "./FindPerson"
import { Landscape } from "./Landscape"
import { LifePanel } from "./LifePanel"
import { useFamily } from "./useFamily"
import { useTimeWalk } from "./useTimeWalk"

const PILL =
  "inline-flex h-12 shrink-0 items-center gap-2 rounded-full border border-black/5 bg-white/95 px-4 text-base font-medium text-earth-900 shadow-md transition-colors hover:bg-sage-100 focus-visible:outline-2 focus-visible:outline-primary-dark dark:border-white/10 dark:bg-dark-card dark:text-white dark:hover:bg-dark-surface"

/** Counts from the last year shown to the new one, like dialling a time machine. */
function RollingYear({ year }: { year: number }) {
  const [shown, setShown] = useState(year)
  const shownRef = useRef(year)
  useEffect(() => {
    const from = shownRef.current
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      shownRef.current = year
      setShown(year)
      return
    }
    const began = performance.now()
    let frame = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, Math.max(0, (now - began) / 900))
      shownRef.current = Math.round(from + (year - from) * (1 - (1 - t) ** 3))
      setShown(shownRef.current)
      if (t < 1) frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [year])
  return <span className="tabular-nums">{shown}</span>
}

/**
 * The family tree as a place you walk through. One person at the centre with
 * their closest family around them; tap anyone to step to them.
 */
export function FamilyExplorer({ personId }: { personId: string }) {
  const navigate = useNavigate()
  const router = useRouter()
  const canGoBack = useCanGoBack()
  const queryClient = useQueryClient()
  const setLinkedPersonId = useAuthStore((s) => s.setLinkedPersonId)
  const { user, graph, meId, relationTo, isError, refetch } = useFamily()
  const [adding, setAdding] = useState<RelationshipType | null>(null)

  const goTo = useCallback(
    (id: string) => navigate({ to: "/tree/$personId", params: { personId: id } }),
    [navigate],
  )
  const walk = useTimeWalk(personId, goTo)

  const linkMe = useMutation({
    mutationFn: async () => (await api.put("/auth/me/linked-person", { person_id: personId })).data,
    onSuccess: (data: { linked_person_id: string }) => setLinkedPersonId(data.linked_person_id),
  })

  if (isError) return <FamilyShell><FamilyError onRetry={refetch} /></FamilyShell>
  if (!graph) return <FamilyShell><FamilyLoading /></FamilyShell>

  const person = graph.people.get(personId)
  if (!person) {
    return (
      <FamilyShell>
        <FamilyMessage>
          <p>We can't find that person in the tree. They may have been removed or merged with someone else.</p>
          <Link to="/tree" className="inline-block rounded-full bg-primary-dark px-6 py-3 font-medium text-white hover:bg-primary hover:text-earth-900">
            Back to the family tree
          </Link>
        </FamilyMessage>
      </FamilyShell>
    )
  }

  const era = eraFor(person.birthYear)
  const generation = meId ? (generationsFrom(graph, meId).get(personId) ?? 0) : 0
  const line = longestAncestorLine(graph, personId)
  const canEdit = user?.role === "admin" || user?.role === "editor"
  const relation = relationTo(personId)

  return (
    <FamilyShell>
      <Landscape era={era} generation={generation} />
      <p aria-live="polite" className="sr-only">
        Now showing {person.fullName}, {formatYears(person)}. {relation}
      </p>

      <div className="absolute inset-0 flex flex-col pt-[4.25rem] sm:pt-20">
        {/* Getting around */}
        <nav aria-label="Family tree" className="relative z-30 flex flex-wrap items-center justify-center gap-2 px-3 pb-2 lg:absolute lg:inset-x-56 lg:top-3 lg:flex-nowrap lg:pb-0">
          <div className="w-full sm:w-80 lg:order-3 lg:w-auto lg:min-w-0 lg:max-w-sm lg:flex-1">
            <FindPerson graph={graph} onSelect={goTo} relationTo={relationTo} />
          </div>
          {canGoBack && (
            <button onClick={() => router.history.back()} className={PILL} aria-label="Go back">
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          {meId && meId !== personId && (
            <Link to="/tree/$personId" params={{ personId: meId }} className={PILL}>
              <House className="h-5 w-5" /> Me
            </Link>
          )}
          <Link to="/tree/everyone" className={`${PILL} lg:order-4`}>
            <Users className="h-5 w-5" /> Everyone
          </Link>
          {line.length > 2 && !walk.active && (
            <button onClick={() => walk.start(line)} className={`${PILL} lg:order-5`}>
              <History className="h-5 w-5" />
              <span className="sm:hidden">Back in time</span>
              <span className="hidden sm:inline">Walk back in time</span>
            </button>
          )}
        </nav>

        <div className="flex min-h-0 flex-1">
          <main data-scroller className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-28 sm:pb-10">
            <div className="px-5 pt-1 font-serif text-earth-900 lg:absolute lg:left-5 lg:top-24 lg:px-0 dark:text-white">
              {person.birthYear && (
                <p className="text-4xl font-medium leading-none lg:text-5xl"><RollingYear year={person.birthYear} /></p>
              )}
              <p className="mt-1 text-lg italic">{era.name}</p>
            </div>

            <FamilyScene
              graph={graph}
              person={person}
              relationTo={relationTo}
              onAdd={canEdit ? setAdding : undefined}
              onThisIsMe={user && !user.linkedPersonId ? () => linkMe.mutate() : undefined}
            />
            {linkMe.isError && (
              <p role="alert" className="mx-auto max-w-sm rounded-xl bg-red-50 p-3 text-center text-red-700">
                We couldn't link you to {person.firstName}. Someone else may already be linked to them.
              </p>
            )}

            <div className="mx-3 mt-6 rounded-3xl bg-white/95 shadow-xl xl:hidden dark:bg-dark-surface">
              <LifePanel key={personId} graph={graph} person={person} meId={meId} />
            </div>
          </main>

          <div className="hidden w-96 shrink-0 overflow-y-auto border-l border-black/5 bg-white/95 shadow-xl xl:block dark:border-white/10 dark:bg-dark-surface">
            <LifePanel key={personId} graph={graph} person={person} meId={meId} />
          </div>
        </div>
      </div>

      {walk.active && (
        <div
          role="group"
          aria-label="Walk back in time"
          className="absolute inset-x-3 bottom-20 z-40 mx-auto flex max-w-md items-center gap-2 rounded-full bg-earth-900 py-2 pl-5 pr-2 text-white shadow-2xl sm:bottom-6 xl:right-96"
        >
          <p className="min-w-0 flex-1 truncate text-base">
            {walk.atEnd ? "The furthest back we know" : `Generation ${walk.step} of ${walk.total}`}
          </p>
          {!walk.atEnd && (
            <>
              <button onClick={walk.togglePause} aria-label={walk.paused ? "Continue" : "Pause"} className="rounded-full p-2.5 hover:bg-white/15">
                {walk.paused ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
              </button>
              <button onClick={walk.skip} aria-label="Next generation" className="rounded-full p-2.5 hover:bg-white/15">
                <SkipForward className="h-5 w-5" />
              </button>
            </>
          )}
          <button onClick={walk.stop} aria-label="Stop walking" className="rounded-full p-2.5 hover:bg-white/15">
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      <AddMemberModal
        open={adding !== null}
        onClose={() => setAdding(null)}
        onCreated={() => queryClient.invalidateQueries({ queryKey: ["tree"] })}
        existingPersons={[...graph.people.values()].map((p) => ({
          id: p.id,
          label: p.birthYear ? `${p.fullName} (b. ${p.birthYear})` : p.fullName,
        }))}
        defaultConnectTo={personId}
        defaultRelationship={adding ?? undefined}
      />
    </FamilyShell>
  )
}
