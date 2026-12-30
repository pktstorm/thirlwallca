import { useMemo, useState } from "react"
import { Link } from "@tanstack/react-router"
import { ChevronLeft, ChevronRight, Sparkles, TreePine, X } from "lucide-react"
import { formatYears, parentsOf, type FamilyGraph } from "../../lib/family"
import { cn } from "../../lib/utils"
import { Portrait } from "../family/PersonTile"
import { useFamily } from "../family/useFamily"
import { LoadState } from "../layout/ProblemPage"
import { Modal, ModalClose, ModalTitle } from "../ui/modal"

const STEPS = [
  "You",
  "Your parents",
  "Your grandparents",
  "Your great-grandparents",
  "Your 2nd great-grandparents",
  "Your 3rd great-grandparents",
]

/** The person, then their parents, their parents' parents, and so on. */
function ancestorSteps(graph: FamilyGraph, personId: string): string[][] {
  const steps = [[personId]]
  const seen = new Set(steps[0])
  while (steps.length < STEPS.length) {
    const next = [...new Set(steps.at(-1)!.flatMap((id) => parentsOf(graph, id)))].filter((id) => !seen.has(id))
    if (next.length === 0) break
    next.forEach((id) => seen.add(id))
    steps.push(next)
  }
  return steps
}

export function FamilyTour({ personId, onClose }: { personId: string; onClose: () => void }) {
  const [current, setCurrent] = useState(0)
  const { graph, isError, refetch } = useFamily()
  const steps = useMemo(() => (graph?.people.has(personId) ? ancestorSteps(graph, personId) : []), [graph, personId])
  const last = steps.length - 1
  const go = (step: number) => setCurrent(Math.max(0, Math.min(last, step)))

  if (!graph) {
    return (
      <Modal onClose={onClose} className="flex max-w-sm flex-col items-center gap-3 p-8">
        <ModalTitle className="sr-only">Meet Your Family</ModalTitle>
        <LoadState error={isError} onRetry={refetch} what="your family" />
      </Modal>
    )
  }

  return (
    <Modal onClose={onClose} className="max-w-lg overflow-hidden">
      <div
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") go(current + 1)
          if (e.key === "ArrowLeft") go(current - 1)
        }}
      >
        <div className="flex items-center justify-between bg-gradient-to-r from-primary-darker to-bg-dark px-6 py-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" />
            <ModalTitle className="font-bold text-white">Meet Your Family</ModalTitle>
          </div>
          <ModalClose aria-label="Close" className="text-white/70 transition-colors hover:text-white">
            <X className="h-5 w-5" />
          </ModalClose>
        </div>

        <div className="px-6 pt-4">
          <div className="flex gap-1" aria-hidden>
            {steps.map((_, i) => (
              <div key={i} className={cn("h-1 flex-1 rounded-full", i <= current ? "bg-primary" : "bg-sage-200 dark:bg-dark-border")} />
            ))}
          </div>
          <p className="mt-2 text-xs text-sage-500">
            Step {current + 1} of {steps.length}
          </p>
        </div>

        <div className="px-6 py-5">
          <h3 className="mb-4 text-lg font-bold text-primary-dark dark:text-primary">{STEPS[current]}</h3>
          <div className="max-h-72 space-y-3 overflow-y-auto">
            {steps[current]?.map((id) => {
              const person = graph.people.get(id)!
              return (
                <Link
                  key={id}
                  to="/person/$personId"
                  params={{ personId: id }}
                  onClick={onClose}
                  className="flex items-center gap-3 rounded-xl bg-sage-50 p-3 transition-colors hover:bg-sage-100 dark:bg-dark-surface dark:hover:bg-dark-card"
                >
                  <Portrait person={person} size="xs" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-earth-900 dark:text-dark-text">{person.fullName}</p>
                    <p className="text-sm text-sage-500">{[formatYears(person), person.occupation].filter(Boolean).join(" · ")}</p>
                  </div>
                </Link>
              )
            })}
          </div>
          {current === last && last < STEPS.length - 1 && (
            <p className="mt-4 text-sm text-sage-500">
              {last === 0 ? "Nobody has added your parents yet." : "That's as far back as the tree goes, for now."}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between px-6 pb-5">
          <button
            onClick={() => go(current - 1)}
            disabled={current === 0}
            className="flex items-center gap-1 text-sm font-medium text-sage-500 transition-colors hover:text-earth-900 disabled:opacity-30 dark:hover:text-dark-text"
          >
            <ChevronLeft className="h-4 w-4" /> Previous
          </button>
          {current < last ? (
            <button
              onClick={() => go(current + 1)}
              className="flex items-center gap-1 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-earth-900 transition-colors hover:bg-primary-dark hover:text-white"
            >
              Next <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <Link
              to="/tree"
              onClick={onClose}
              className="flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-earth-900 transition-colors hover:bg-primary-dark hover:text-white"
            >
              <TreePine className="h-4 w-4" /> Explore the tree
            </Link>
          )}
        </div>
      </div>
    </Modal>
  )
}
