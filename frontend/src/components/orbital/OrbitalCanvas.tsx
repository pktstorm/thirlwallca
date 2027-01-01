// site/frontend/src/components/orbital/OrbitalCanvas.tsx
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { Plus, Minus, LocateFixed } from "lucide-react"
import { usePersonOrbit, buildControlOptions } from "../../hooks/usePersonOrbit"
import { useTreeDisplayStore } from "../../stores/treeDisplayStore"
import { useOrbitalStore } from "../../stores/orbitalStore"
import { useTreeStore } from "../../stores/treeStore"
import { computeOrbitalLayout } from "./orbitalLayout"
import { OrbitalRings } from "./OrbitalRings"
import { OrbitalEdges } from "./OrbitalEdges"
import { OrbitalPersonTile } from "./OrbitalPersonTile"
import type { Slot, OrbitalPersonRef } from "./orbitalTypes"

interface Props {
  focusPersonId: string
}

const MIN_ZOOM = 0.2
const MAX_ZOOM = 4
const ZOOM_STEP = 1.2  // multiplier per zoom-button click
const WHEEL_ZOOM_FACTOR = 0.0015  // sensitivity of wheel zoom

interface Transform {
  panX: number
  panY: number
  zoom: number
}

/** Zoom while keeping the point under the cursor or fingers where it is. */
function zoomAbout(t: Transform, x: number, y: number, factor: number): Transform {
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, t.zoom * factor))
  const ratio = zoom / t.zoom
  return { zoom, panX: x - (x - t.panX) * ratio, panY: y - (y - t.panY) * ratio }
}

export function OrbitalCanvas({ focusPersonId }: Props) {
  // Container DOM node is tracked via state (not a plain ref) so effects re-run when it mounts.
  // The component has early returns for the loading/error/no-data branches, which means the
  // ref-attached div doesn't exist on the first render — a classic "useEffect with [] deps and
  // ref.current is null" bug. Using a setState-backed ref makes the wheel listener and resize
  // observer attach correctly when the canvas div first appears.
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null)
  const [viewport, setViewport] = useState({ width: 800, height: 600 })
  const [transform, setTransform] = useState({ panX: 0, panY: 0, zoom: 1 })
  const dragStateRef = useRef<{
    startClientX: number
    startClientY: number
    startPanX: number
    startPanY: number
  } | null>(null)
  const [isDragging, setIsDragging] = useState(false)

  const display = useTreeDisplayStore()
  const orbital = useOrbitalStore()
  const setFocusedPerson = useTreeStore((s) => s.setFocusedPerson)
  const setBranchPersonId = useTreeStore((s) => s.setBranchPersonId)

  const options = buildControlOptions(
    {
      ancestorDepth: display.ancestorDepth,
      descendantDepth: display.descendantDepth,
      showSpouses: display.showSpouses,
      showPhotos: display.showPhotos,
      highlightDirectLine: display.highlightDirectLine,
      livingDeceasedStyling: display.livingDeceasedStyling,
      labelDensity: display.labelDensity,
    },
    {
      showSiblings: orbital.showSiblings,
      colorByBranch: orbital.colorByBranch,
      recenterOnSingleClick: orbital.recenterOnSingleClick,
    },
  )

  const { data, isLoading, error } = usePersonOrbit(focusPersonId, {
    ancestorDepth: options.ancestorDepth,
    descendantDepth: options.descendantDepth,
    includeSiblings: options.showSiblings,
    includeSpouses: options.showSpouses,
  })

  useEffect(() => {
    if (!containerEl) return
    const ro = new ResizeObserver((entries) => {
      const e = entries[0]
      if (!e) return
      setViewport({ width: e.contentRect.width, height: e.contentRect.height })
    })
    ro.observe(containerEl)
    return () => ro.disconnect()
  }, [containerEl])

  // Reset pan/zoom when the focus person changes — the orbit recomputes around a new center.
  useEffect(() => {
    setTransform({ panX: 0, panY: 0, zoom: 1 })
  }, [focusPersonId])

  const resetView = useCallback(() => {
    setTransform({ panX: 0, panY: 0, zoom: 1 })
  }, [])

  const zoomIn = useCallback(() => {
    setTransform((t) => ({ ...t, zoom: Math.min(MAX_ZOOM, t.zoom * ZOOM_STEP) }))
  }, [])

  const zoomOut = useCallback(() => {
    setTransform((t) => ({ ...t, zoom: Math.max(MIN_ZOOM, t.zoom / ZOOM_STEP) }))
  }, [])

  // Wheel zoom: pivots around the cursor position so the point under the cursor stays put.
  // Attached via addEventListener with { passive: false } in the effect below (React's synthetic
  // onWheel is passive by default, which makes preventDefault() a no-op and emits a console
  // warning). Without preventDefault(), the page would also scroll when wheeling inside the
  // canvas.
  useEffect(() => {
    if (!containerEl) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const rect = containerEl.getBoundingClientRect()
      const cursorX = e.clientX - rect.left - rect.width / 2
      const cursorY = e.clientY - rect.top - rect.height / 2
      setTransform((t) => zoomAbout(t, cursorX, cursorY, Math.exp(-e.deltaY * WHEEL_ZOOM_FACTOR)))
    }
    containerEl.addEventListener("wheel", onWheel, { passive: false })
    return () => containerEl.removeEventListener("wheel", onWheel)
  }, [containerEl])

  // One finger drags, two pinch. Each move is measured from the last, so lifting
  // or adding a finger part-way through doesn't make the picture jump.
  useEffect(() => {
    if (!containerEl) return
    let last: { x: number; y: number; spread: number } | null = null
    const read = (e: TouchEvent) => {
      const [a, b] = [e.touches[0], e.touches[1]]
      if (!a) return null
      const rect = containerEl.getBoundingClientRect()
      return {
        x: (b ? (a.clientX + b.clientX) / 2 : a.clientX) - rect.left - rect.width / 2,
        y: (b ? (a.clientY + b.clientY) / 2 : a.clientY) - rect.top - rect.height / 2,
        spread: b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0,
      }
    }
    const onFingers = (e: TouchEvent) => {
      last = read(e)
    }
    const onMove = (e: TouchEvent) => {
      const from = last
      const to = read(e)
      last = to
      if (!from || !to) return
      const factor = from.spread && to.spread ? to.spread / from.spread : 1
      setTransform((t) => zoomAbout({ ...t, panX: t.panX + to.x - from.x, panY: t.panY + to.y - from.y }, to.x, to.y, factor))
    }
    containerEl.addEventListener("touchstart", onFingers, { passive: true })
    containerEl.addEventListener("touchend", onFingers)
    containerEl.addEventListener("touchcancel", onFingers)
    containerEl.addEventListener("touchmove", onMove, { passive: true })
    return () => {
      containerEl.removeEventListener("touchstart", onFingers)
      containerEl.removeEventListener("touchend", onFingers)
      containerEl.removeEventListener("touchcancel", onFingers)
      containerEl.removeEventListener("touchmove", onMove)
    }
  }, [containerEl])

  const handleMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      // Only start a drag on the canvas background (not on tiles or settings).
      // Tiles intercept clicks via their own onClick; this fires for clicks on the SVG/empty area.
      if (e.button !== 0) return
      dragStateRef.current = {
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: transform.panX,
        startPanY: transform.panY,
      }
      setIsDragging(true)
    },
    [transform.panX, transform.panY],
  )

  useEffect(() => {
    if (!isDragging) return
    const onMove = (e: MouseEvent) => {
      const start = dragStateRef.current
      if (!start) return
      setTransform((t) => ({
        ...t,
        panX: start.startPanX + (e.clientX - start.startClientX),
        panY: start.startPanY + (e.clientY - start.startClientY),
      }))
    }
    const onUp = () => {
      dragStateRef.current = null
      setIsDragging(false)
    }
    window.addEventListener("mousemove", onMove)
    window.addEventListener("mouseup", onUp)
    return () => {
      window.removeEventListener("mousemove", onMove)
      window.removeEventListener("mouseup", onUp)
    }
  }, [isDragging])

  const layout = useMemo(() => {
    if (!data) return null
    return computeOrbitalLayout(data, options, viewport)
  }, [data, options, viewport])

  const personById = useMemo(() => {
    const m = new Map<string, OrbitalPersonRef>()
    if (!data) return m
    const d = data
    m.set(d.focus.id, d.focus)
    for (const gen of d.ancestorsByGeneration) for (const a of gen) m.set(a.id, a)
    function walk(node: typeof d.descendants[number]) {
      m.set(node.id, node)
      node.children.forEach(walk)
    }
    d.descendants.forEach(walk)
    d.siblings.forEach((s) => m.set(s.id, s))
    d.spouses.forEach((s) => m.set(s.id, s))
    return m
  }, [data])

  function handleClick(slot: Slot) {
    setFocusedPerson(slot.personId)
    if (options.recenterOnSingleClick) {
      setBranchPersonId(slot.personId)
    }
  }

  function handleDoubleClick(slot: Slot) {
    setBranchPersonId(slot.personId)
    setFocusedPerson(slot.personId)
  }

  if (isLoading) return <div className="p-4 text-sage-500">Loading orbital view…</div>
  if (error) return <div className="p-4 text-red-700 dark:text-red-400">Failed to load orbital view.</div>
  if (!data || !layout) return null

  // Combined transform applied to the rings/edges/tiles content. The viewBox is sized to the
  // viewport at zoom=1, so applying CSS transform pans/zooms naturally around the viewport center.
  const transformStyle = `translate(${transform.panX}px, ${transform.panY}px) scale(${transform.zoom})`

  return (
    <div
      ref={setContainerEl}
      className="relative w-full h-full touch-none overflow-hidden text-earth-900 dark:text-dark-text select-none"
      style={{ cursor: isDragging ? "grabbing" : "grab" }}
      onMouseDown={handleMouseDown}
    >
      {/* Pan/zoom wrapper — transforms both layers identically. */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          transform: transformStyle,
          transformOrigin: "center center",
        }}
      >
        {/* Centered SVG that draws rings + edges */}
        <svg
          width="100%"
          height="100%"
          viewBox={`${-viewport.width / 2} ${-viewport.height / 2} ${viewport.width} ${viewport.height}`}
          style={{ position: "absolute", inset: 0 }}
        >
          <OrbitalRings rings={layout.rings} />
          <OrbitalEdges edges={layout.edges} />
        </svg>

        {/* Tile layer — absolute-positioned div centered at viewport center */}
        <div
          style={{
            position: "absolute",
            left: viewport.width / 2,
            top: viewport.height / 2,
            width: 0,
            height: 0,
          }}
        >
          {layout.slots.map((slot) => {
            const person = personById.get(slot.personId)
            if (!person) return null
            return (
              <OrbitalPersonTile
                key={slot.id}
                slot={slot}
                person={person}
                options={options}
                isFocus={slot.personId === data.focus.id && !slot.isSpouse && !slot.isSibling}
                dense={layout.rings.find((r) => r.generation === slot.ring)?.dense ?? false}
                onClick={() => handleClick(slot)}
                onDoubleClick={() => handleDoubleClick(slot)}
              />
            )
          })}
        </div>
      </div>

      {/* Zoom + reset controls. Stop propagation so clicking them doesn't start a drag. */}
      <div
        className="absolute bottom-20 lg:bottom-50 right-3 sm:right-4 z-10 flex flex-col gap-0 rounded-xl overflow-hidden shadow-lg dark:shadow-black/20 border border-sage-200 dark:border-dark-border"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button
          onClick={zoomIn}
          className="bg-white/90 dark:bg-dark-card/90 backdrop-blur-sm p-2.5 hover:bg-sage-50 dark:hover:bg-dark-surface transition-colors text-earth-900 dark:text-dark-text border-b border-sage-200 dark:border-dark-border"
          aria-label="Zoom in"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          onClick={zoomOut}
          className="bg-white/90 dark:bg-dark-card/90 backdrop-blur-sm p-2.5 hover:bg-sage-50 dark:hover:bg-dark-surface transition-colors text-earth-900 dark:text-dark-text border-b border-sage-200 dark:border-dark-border"
          aria-label="Zoom out"
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          onClick={resetView}
          className="bg-white/90 dark:bg-dark-card/90 backdrop-blur-sm p-2.5 hover:bg-primary/10 dark:hover:bg-primary/10 transition-colors text-primary-dark dark:text-primary"
          aria-label="Reset view"
          title="Reset view"
        >
          <LocateFixed className="w-4 h-4" />
        </button>
      </div>

      {layout.rings.filter((r) => r.hemisphere === "top").length === 0 && (
        <div className="absolute top-32 left-1/2 -translate-x-1/2 text-xs px-3 py-1 rounded-full bg-sage-50 dark:bg-dark-surface text-sage-500 border border-sage-200 dark:border-dark-border pointer-events-none">
          No ancestors recorded
        </div>
      )}
      {layout.rings.filter((r) => r.hemisphere === "bottom").length === 0 && (
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 text-xs px-3 py-1 rounded-full bg-sage-50 dark:bg-dark-surface text-sage-500 border border-sage-200 dark:border-dark-border pointer-events-none">
          No descendants recorded
        </div>
      )}
    </div>
  )
}
