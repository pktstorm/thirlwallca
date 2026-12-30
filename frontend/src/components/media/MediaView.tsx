import { ExternalLink, FileText, Music, Play } from "lucide-react"

interface MediaViewProps {
  url: string
  title: string | null
  mediaType: string
  className?: string
  style?: React.CSSProperties
}

/** A scanned certificate is often filed as a document but is really a picture. */
const isPicture = ({ url, mediaType }: { url: string; mediaType: string }) =>
  mediaType === "photo" || /\.(jpe?g|png|webp|gif)(\?|$)/i.test(url)

/** One item, big: pictures are shown, recordings and films play, documents open. */
export function MediaView({ url, title, mediaType, className, style }: MediaViewProps) {
  if (isPicture({ url, mediaType })) return <img src={url} alt={title ?? "Photo"} className={className} style={style} />
  if (mediaType === "video")
    return <video key={url} src={url} controls playsInline aria-label={title ?? "Video"} className={className} />
  if (mediaType === "audio")
    return (
      <div className="relative w-[90vw] max-w-md space-y-5 rounded-2xl bg-white p-6 text-center dark:bg-dark-card">
        <Music className="mx-auto h-10 w-10 text-sage-400" />
        <p className="font-semibold text-earth-900 dark:text-dark-text">{title ?? "Recording"}</p>
        <audio key={url} src={url} controls className="w-full" aria-label={title ?? "Recording"} />
      </div>
    )
  return (
    <div className="relative w-[90vw] max-w-md space-y-5 rounded-2xl bg-white p-8 text-center dark:bg-dark-card">
      <FileText className="mx-auto h-12 w-12 text-sage-400" />
      <p className="font-semibold text-earth-900 dark:text-dark-text">{title ?? "Document"}</p>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-3 font-bold text-earth-900 transition-colors hover:bg-primary-dark hover:text-white"
      >
        <ExternalLink className="h-4 w-4" />
        Open the document
      </a>
    </div>
  )
}

/** One item, small and square, for a grid. */
export function MediaThumbnail({ url, title, mediaType, className }: MediaViewProps) {
  if (isPicture({ url, mediaType })) return <img src={url} alt={title ?? "Photo"} loading="lazy" className={`object-cover ${className}`} />
  const Icon = mediaType === "video" ? Play : mediaType === "audio" ? Music : FileText
  const kind = mediaType === "video" ? "Video" : mediaType === "audio" ? "Recording" : "Document"
  return (
    <span className={`flex flex-col items-center justify-center gap-2 bg-parchment p-2 text-center dark:bg-dark-card ${className}`}>
      <Icon className="h-7 w-7 text-sage-400" aria-hidden />
      <span className="line-clamp-2 text-xs font-medium text-earth-900 dark:text-dark-text">{title ?? kind}</span>
    </span>
  )
}
