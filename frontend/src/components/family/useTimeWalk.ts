import { useEffect, useState } from "react"

const STEP_MS = 4200

/**
 * "Walk back in time": steps the scene up a line of ancestors on its own.
 * Going anywhere that isn't on the line (tapping a relative, searching) ends it.
 */
export function useTimeWalk(currentId: string, goTo: (id: string) => void) {
  const [line, setLine] = useState<string[]>([])
  const [paused, setPaused] = useState(false)
  const index = line.indexOf(currentId)
  const active = index >= 0
  const next = active ? line[index + 1] : undefined

  // Wandered off the line: forget it, so coming back later doesn't resume it.
  if (line.length > 0 && !active) setLine([])

  useEffect(() => {
    if (!next || paused) return
    const timer = setTimeout(() => goTo(next), STEP_MS)
    return () => clearTimeout(timer)
  }, [next, paused, goTo])

  return {
    active,
    paused,
    step: index + 1,
    total: line.length,
    atEnd: active && !next,
    start: (ids: string[]) => {
      setPaused(false)
      setLine(ids)
      if (ids[1]) goTo(ids[1])
    },
    skip: () => next && goTo(next),
    togglePause: () => setPaused((p) => !p),
    stop: () => setLine([]),
  }
}
