import { useState, useEffect, useMemo, useCallback, useRef } from "react"
import { Map as MapGL, NavigationControl, Marker, Popup, Source, Layer } from "react-map-gl/maplibre"
import "maplibre-gl/dist/maplibre-gl.css"
import "../../lib/maplibreWorker"
import { useQuery } from "@tanstack/react-query"
import { Play, Pause, RotateCcw, X, MapPin } from "lucide-react"
import { api } from "../../lib/api"
import type { MapPlace } from "../../types/location"
import { cn } from "../../lib/utils"
import { LoadState } from "../layout/ProblemPage"
import { Modal, ModalClose, ModalTitle } from "../ui/modal"

interface LifePathMapProps {
  personId: string
  personName: string
  onClose: () => void
}

const mapStyle = {
  version: 8 as const,
  sources: {
    osm: {
      type: "raster" as const,
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: '&copy; OpenStreetMap contributors',
    },
  },
  layers: [{
    id: "osm", type: "raster" as const, source: "osm",
    paint: { "raster-saturation": -0.4, "raster-brightness-max": 0.92 },
  }],
}

const PLACE_COLORS: Record<string, string> = {
  birth: "#3b82f6",
  residence: "#f59e0b",
  death: "#6b7280",
}

function buildCurvedLine(from: [number, number], to: [number, number]): [number, number][] {
  const [fLng, fLat] = from
  const [tLng, tLat] = to
  const midLng = (fLng + tLng) / 2, midLat = (fLat + tLat) / 2
  const dx = tLng - fLng, dy = tLat - fLat
  const dist = Math.sqrt(dx * dx + dy * dy)
  const curve = dist * 0.15
  const cpLng = midLng + (-dy / dist) * curve
  const cpLat = midLat + (dx / dist) * curve
  const pts: [number, number][] = []
  for (let i = 0; i <= 40; i++) {
    const t = i / 40, inv = 1 - t
    pts.push([
      inv * inv * fLng + 2 * inv * t * cpLng + t * t * tLng,
      inv * inv * fLat + 2 * inv * t * cpLat + t * t * tLat,
    ])
  }
  return pts
}

export function LifePathMap({ personId, personName, onClose }: LifePathMapProps) {
  const [currentStep, setCurrentStep] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [selectedStop, setSelectedStop] = useState<number | null>(null)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const { data: trailData, error, refetch } = useQuery<{ places: MapPlace[] }>({
    queryKey: ["life-path", personId],
    queryFn: async () => {
      const res = await api.get(`/map/ancestor-trail/${personId}`, { params: { max_generations: 0 } })
      return res.data
    },
  })

  // Sort places chronologically: birth → residences by year → death
  const stops = useMemo(() => {
    if (!trailData?.places) return []
    const places = [...trailData.places]
    places.sort((a, b) => {
      const typeOrder = (t: string) => t === "birth" ? 0 : t === "death" ? 2 : 1
      if (typeOrder(a.place_type) !== typeOrder(b.place_type)) return typeOrder(a.place_type) - typeOrder(b.place_type)
      return (a.year ?? 0) - (b.year ?? 0)
    })
    // Deduplicate consecutive same locations
    const deduped: MapPlace[] = []
    for (const p of places) {
      if (deduped.length === 0 || deduped[deduped.length - 1]!.location_id !== p.location_id) {
        deduped.push(p)
      }
    }
    return deduped
  }, [trailData])

  // Build path GeoJSON up to current step
  const pathGeojson = useMemo(() => {
    const features: any[] = []
    const visibleStops = stops.slice(0, currentStep + 1)
    for (let i = 0; i < visibleStops.length - 1; i++) {
      const from = visibleStops[i]!, to = visibleStops[i + 1]!
      features.push({
        type: "Feature",
        geometry: {
          type: "LineString",
          coordinates: buildCurvedLine([from.longitude, from.latitude], [to.longitude, to.latitude]),
        },
        properties: {},
      })
    }
    return { type: "FeatureCollection" as const, features }
  }, [stops, currentStep])

  // Playback
  useEffect(() => {
    if (isPlaying) {
      intervalRef.current = setInterval(() => {
        setCurrentStep((s) => {
          if (s >= stops.length - 1) {
            setIsPlaying(false)
            return s
          }
          return s + 1
        })
      }, 1500)
      return () => { if (intervalRef.current) clearInterval(intervalRef.current) }
    } else {
      if (intervalRef.current) { clearInterval(intervalRef.current); intervalRef.current = null }
    }
  }, [isPlaying, stops.length])

  const handlePlay = useCallback(() => {
    if (currentStep >= stops.length - 1) setCurrentStep(0)
    setIsPlaying(true)
  }, [currentStep, stops.length])

  const handleReset = useCallback(() => {
    setCurrentStep(0)
    setIsPlaying(false)
    setSelectedStop(null)
  }, [])

  // Center map on current stop
  const center = stops[currentStep]
  const visibleStops = stops.slice(0, currentStep + 1)

  if (stops.length === 0) {
    return (
      <Modal onClose={onClose} className="max-w-sm p-8 text-center">
          <ModalTitle className="sr-only">{personName}&apos;s Life Path</ModalTitle>
          {trailData ? (
            <>
              <MapPin className="h-10 w-10 text-sage-400 mx-auto mb-3" />
              <p className="text-earth-900 dark:text-dark-text">
                There are no places on record for {personName} yet. Add a birthplace or a home to their profile to see their journey.
              </p>
            </>
          ) : (
            <LoadState error={error} onRetry={refetch} what="the map" />
          )}
          <button onClick={onClose} className="mt-4 text-sm text-primary-dark dark:text-primary hover:text-primary-dark dark:hover:text-primary">Close</button>
      </Modal>
    )
  }

  return (
    <Modal onClose={onClose} className="fixed inset-0 flex max-w-none flex-col rounded-none border-0 bg-black dark:bg-black">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-black/50">
        <div>
          <ModalTitle className="text-white font-bold text-lg">{personName}&apos;s Life Path</ModalTitle>
          <p className="text-white/60 text-xs">
            {stops.length} locations &bull; {stops[0]?.year ?? "?"} &ndash; {stops[stops.length - 1]?.year ?? "?"}
          </p>
        </div>
        <ModalClose aria-label="Close" className="p-2 text-white/60 hover:text-white transition-colors">
            <X className="h-5 w-5" />
          </ModalClose>
      </div>

      {/* Map */}
      <div className="flex-1">
        <MapGL
          initialViewState={{
            longitude: center?.longitude ?? 0,
            latitude: center?.latitude ?? 0,
            zoom: 4,
          }}
          style={{ width: "100%", height: "100%" }}
          mapStyle={mapStyle}
        >
          <NavigationControl position="top-right" />

          {/* Path lines */}
          <Source id="life-path-lines" type="geojson" data={pathGeojson}>
            <Layer id="life-path-glow" type="line" paint={{ "line-color": "#30e86e", "line-width": 5, "line-opacity": 0.15, "line-blur": 3 }} />
            <Layer id="life-path-line" type="line" paint={{ "line-color": "#30e86e", "line-width": 2.5, "line-opacity": 0.8, "line-dasharray": [2, 2] }} />
          </Source>

          {/* Stop markers */}
          {visibleStops.map((stop, i) => {
            const color = PLACE_COLORS[stop.place_type] ?? "#30e86e"
            const isCurrent = i === currentStep
            return (
              <Marker key={`${stop.location_id}-${i}`} longitude={stop.longitude} latitude={stop.latitude} anchor="center">
                <button aria-label={stop.city ?? "Stop"}
                  onClick={() => setSelectedStop(selectedStop === i ? null : i)}
                  className={cn("rounded-full border-2 border-white shadow-lg transition-all",
                    isCurrent ? "w-5 h-5 scale-125" : "w-3.5 h-3.5")}
                  style={{ backgroundColor: color }}
                />
              </Marker>
            )
          })}

          {/* Popup for selected stop */}
          {selectedStop !== null && visibleStops[selectedStop] && (
            <Popup
              longitude={visibleStops[selectedStop]!.longitude}
              latitude={visibleStops[selectedStop]!.latitude}
              anchor="bottom" offset={12} closeButton closeOnClick={false}
              onClose={() => setSelectedStop(null)}
            >
              <div className="px-2 py-1.5 min-w-[120px]">
                <p className="font-bold text-earth-900 text-xs capitalize">{visibleStops[selectedStop]!.place_type}</p>
                <p className="text-xs text-sage-400">{visibleStops[selectedStop]!.city}{visibleStops[selectedStop]!.country ? `, ${visibleStops[selectedStop]!.country}` : ""}</p>
                {visibleStops[selectedStop]!.year && <p className="text-xs text-primary-dark dark:text-primary font-medium">{visibleStops[selectedStop]!.year}</p>}
              </div>
            </Popup>
          )}
        </MapGL>
      </div>

      {/* Timeline controls */}
      <div className="bg-black/70 backdrop-blur-sm px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 max-w-2xl mx-auto sm:flex-nowrap">
          <button aria-label={isPlaying ? "Pause" : "Play"} onClick={isPlaying ? () => setIsPlaying(false) : handlePlay}
            className="w-10 h-10 rounded-full bg-primary flex items-center justify-center text-earth-900 hover:bg-primary-dark hover:text-white transition-colors">
            {isPlaying ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
          </button>
          <button aria-label="Start again" onClick={handleReset} className="p-2 text-white/60 hover:text-white transition-colors">
            <RotateCcw className="h-4 w-4" />
          </button>

          {/* Progress bar */}
          <div className="order-last flex w-full items-center gap-1 sm:order-none sm:w-auto sm:flex-1">
            {stops.map((stop, i) => (
              <button
                key={i}
                onClick={() => { setCurrentStep(i); setIsPlaying(false) }}
                aria-label={`${stop.place_type}: ${stop.city} ${stop.year ? `(${stop.year})` : ""}`}
                title={`${stop.place_type}: ${stop.city} ${stop.year ? `(${stop.year})` : ""}`}
                className="flex h-10 min-w-0 flex-1 cursor-pointer items-center"
              >
                <span
                  className={cn(
                    "w-full rounded-full transition-all",
                    i <= currentStep ? "bg-primary" : "bg-white/20",
                    i === currentStep ? "h-3" : "h-2",
                  )}
                />
              </button>
            ))}
          </div>

          {/* Current stop label */}
          <div className="ml-auto min-w-0 text-right sm:min-w-[120px]">
            {center && (
              <>
                <p className="text-white text-xs font-medium capitalize">{center.place_type}</p>
                <p className="text-white/60 text-xs">{center.city}{center.year ? `, ${center.year}` : ""}</p>
              </>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
