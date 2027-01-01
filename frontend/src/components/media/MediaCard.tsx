import { FileText, Play, Music } from "lucide-react"
import type { Media } from "../../types/media"
import { formatDay } from "../../lib/dates"

interface MediaCardProps {
  media: Media
  onClick?: (media: Media) => void
}

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = Math.floor(seconds % 60)
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
}

function PhotoCard({ media, onClick }: MediaCardProps) {
  const dateStr = formatDay(media.dateTaken, media.dateTakenApprox, "MMM d, yyyy")

  return (
    <button type="button" onClick={() => onClick?.(media)} aria-label={media.title ?? "Untitled photo"} className="block w-full text-left break-inside-avoid mb-3 sm:mb-4 rounded-xl overflow-hidden border border-sage-200 dark:border-dark-border shadow-sm hover:shadow-md transition-shadow group cursor-pointer relative">
      <img
        src={media.url}
        alt={media.title ?? "Photo"}
        className="block min-h-28 w-full object-cover"
        loading="lazy"
      />
      {/* Overlay — always visible on touch, hover on desktop */}
      <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent flex flex-col justify-end p-3 sm:p-4 transition-opacity duration-200 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-visible:opacity-100">
        {media.title && (
          <h3 className="line-clamp-3 text-white font-semibold text-sm leading-tight">
            {media.title}
          </h3>
        )}
        {dateStr && (
          <p className="text-white/80 text-xs mt-1">{dateStr}</p>
        )}
      </div>
    </button>
  )
}

function DocumentCard({ media, onClick }: MediaCardProps) {
  const dateStr = formatDay(media.dateTaken, media.dateTakenApprox, "MMM d, yyyy")

  return (
    <button type="button" onClick={() => onClick?.(media)} aria-label={media.title ?? "Untitled document"} className="block w-full text-left break-inside-avoid mb-3 sm:mb-4 rounded-xl overflow-hidden border border-sage-200 dark:border-dark-border shadow-sm hover:shadow-md transition-shadow cursor-pointer">
      <div className="h-[200px] bg-parchment dark:bg-dark-card flex flex-col items-center justify-center p-4 relative">
        {/* Document type badge */}
        <span className="absolute top-3 left-3 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-100 dark:bg-amber-900/30 text-amber-800 dark:text-amber-300 text-xs font-medium">
          <FileText className="h-3 w-3" />
          Document
        </span>
        <FileText className="h-12 w-12 text-earth-800/40 dark:text-dark-text-muted mb-3" />
        {media.title && (
          <h3 className="text-earth-900 dark:text-dark-text w-full font-semibold text-sm text-center leading-tight line-clamp-2">
            {media.title}
          </h3>
        )}
        {dateStr && (
          <p className="text-sage-400 dark:text-dark-text-muted text-xs mt-1.5">{dateStr}</p>
        )}
      </div>
    </button>
  )
}

function VideoCard({ media, onClick }: MediaCardProps) {
  return (
    <button type="button" onClick={() => onClick?.(media)} aria-label={media.title ?? "Untitled video"} className="block w-full text-left break-inside-avoid mb-3 sm:mb-4 rounded-xl overflow-hidden border border-sage-200 dark:border-dark-border shadow-sm hover:shadow-md transition-shadow group cursor-pointer relative">
      {media.thumbnailUrl ? (
        <img
          src={media.thumbnailUrl}
          alt={media.title ?? "Video"}
          className="w-full block"
          loading="lazy"
        />
      ) : (
        <div className="w-full aspect-video bg-sage-100 dark:bg-dark-surface flex items-center justify-center">
          <Play className="h-8 w-8 text-sage-400 dark:text-dark-text-muted" />
        </div>
      )}
      {/* Play button overlay */}
      <div className="absolute inset-0 flex items-center justify-center">
        <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-full bg-white/90 dark:bg-dark-card/90 backdrop-blur-sm flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
          <Play className="h-6 w-6 text-earth-900 dark:text-dark-text ml-0.5" fill="currentColor" />
        </div>
      </div>
      {/* Duration badge */}
      {media.durationSeconds != null && (
        <span className="absolute bottom-3 right-3 inline-flex items-center px-2 py-1 rounded-md bg-red-600 text-white text-xs font-medium shadow-sm">
          {formatDuration(media.durationSeconds)}
        </span>
      )}
      {/* Title overlay at bottom */}
      {media.title && (
        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/60 to-transparent px-3 pb-3 pt-8">
          <h3 className="line-clamp-3 text-white font-semibold text-sm leading-tight">
            {media.title}
          </h3>
        </div>
      )}
    </button>
  )
}

function AudioCard({ media, onClick }: MediaCardProps) {
  const dateStr = formatDay(media.dateTaken, media.dateTakenApprox, "MMM d, yyyy")

  return (
    <button type="button" onClick={() => onClick?.(media)} aria-label={media.title ?? "Untitled recording"} className="block w-full text-left break-inside-avoid mb-3 sm:mb-4 rounded-xl overflow-hidden border border-sage-200 dark:border-dark-border shadow-sm hover:shadow-md transition-shadow cursor-pointer">
      <div className="h-[200px] bg-sage-50 dark:bg-dark-surface flex flex-col items-center justify-center p-4 relative">
        {/* Audio type badge */}
        <span className="absolute top-3 left-3 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-sage-200 dark:bg-dark-card text-sage-800 dark:text-dark-text text-xs font-medium">
          <Music className="h-3 w-3" />
          Audio
        </span>
        {/* Waveform-like icon */}
        <div className="flex items-end gap-[3px] h-10 mb-3">
          {[0.4, 0.7, 1, 0.6, 0.9, 0.5, 0.8, 0.3, 0.7, 1, 0.4, 0.6].map(
            (scale, i) => (
              <div
                key={i}
                className="w-1.5 bg-primary/60 rounded-full"
                style={{ height: `${scale * 40}px` }}
              />
            ),
          )}
        </div>
        {media.title && (
          <h3 className="text-earth-900 dark:text-dark-text w-full font-semibold text-sm text-center leading-tight line-clamp-2">
            {media.title}
          </h3>
        )}
        <div className="flex items-center gap-2 mt-1.5">
          {dateStr && (
            <p className="text-sage-400 dark:text-dark-text-muted text-xs">{dateStr}</p>
          )}
          {media.durationSeconds != null && (
            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-sage-200 dark:bg-dark-card text-sage-800 dark:text-dark-text text-xs font-medium">
              {formatDuration(media.durationSeconds)}
            </span>
          )}
        </div>
      </div>
    </button>
  )
}

export function MediaCard({ media, onClick }: MediaCardProps) {
  switch (media.mediaType) {
    case "photo":
      return <PhotoCard media={media} onClick={onClick} />
    case "document":
      return <DocumentCard media={media} onClick={onClick} />
    case "video":
      return <VideoCard media={media} onClick={onClick} />
    case "audio":
      return <AudioCard media={media} onClick={onClick} />
    default:
      return <PhotoCard media={media} onClick={onClick} />
  }
}
