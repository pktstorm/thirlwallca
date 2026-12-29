import { setWorkerUrl } from "maplibre-gl"
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url"

// MapLibre can't find its own worker file once Vite has bundled it, and draws
// nothing without it. Import this wherever a map is rendered.
setWorkerUrl(workerUrl)
