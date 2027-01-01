import { useCallback, useEffect, useRef } from "react"
import { X, ChevronLeft, ChevronRight } from "lucide-react"
import { Modal, ModalClose, ModalTitle } from "../ui/modal"
import { MediaView } from "../media/MediaView"

interface MediaItem {
  id: string
  s3_key: string
  title: string | null
  media_type: string
}

interface PhotoLightboxProps {
  items: MediaItem[]
  currentIndex: number
  onClose: () => void
  onNavigate: (index: number) => void
}

/** How far a finger has to travel to count as a swipe rather than a tap. */
const SWIPE_PX = 50

export function PhotoLightbox({ items, currentIndex, onClose, onNavigate }: PhotoLightboxProps) {
  const current = items[currentIndex]
  const swipeFrom = useRef<number | null>(null)

  const handlePrev = useCallback(() => {
    onNavigate(currentIndex > 0 ? currentIndex - 1 : items.length - 1)
  }, [currentIndex, items.length, onNavigate])

  const handleNext = useCallback(() => {
    onNavigate(currentIndex < items.length - 1 ? currentIndex + 1 : 0)
  }, [currentIndex, items.length, onNavigate])

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "ArrowLeft") handlePrev()
      if (e.key === "ArrowRight") handleNext()
    }
    document.addEventListener("keydown", handleKeyDown)
    return () => document.removeEventListener("keydown", handleKeyDown)
  }, [handlePrev, handleNext])

  if (!current) return null

  return (
    <Modal onClose={onClose} className="fixed inset-0 flex max-w-none flex-col rounded-none border-0 bg-black/90 pb-[env(safe-area-inset-bottom)] dark:bg-black/90">
      <ModalTitle className="sr-only">{current.title ?? "Photo"}</ModalTitle>

      <div className="flex items-center justify-between gap-4 p-3 text-sm text-white/80">
        <span className="pl-1">
          {currentIndex + 1} / {items.length}
        </span>
        <ModalClose aria-label="Close" className="rounded-full bg-white/10 p-2 text-white transition-colors hover:bg-white/20">
          <X className="h-5 w-5" />
        </ModalClose>
      </div>

      {/* Tap beside the photo to close it, swipe to see the next one */}
      <div
        className="relative flex min-h-0 flex-1 touch-pan-y touch-pinch-zoom items-center justify-center px-2 sm:px-16"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose()
        }}
        onTouchStart={(e) => {
          // Two fingers zoom, and once zoomed in one finger moves the photo about
          swipeFrom.current = e.touches.length === 1 && (window.visualViewport?.scale ?? 1) < 1.05 ? e.touches[0]!.clientX : null
        }}
        onTouchMove={(e) => {
          if (e.touches.length > 1) swipeFrom.current = null
        }}
        onTouchEnd={(e) => {
          const from = swipeFrom.current
          swipeFrom.current = null
          if (from === null || items.length < 2 || (e.target as HTMLElement).closest("audio, video")) return
          const moved = e.changedTouches[0]!.clientX - from
          if (moved > SWIPE_PX) handlePrev()
          else if (moved < -SWIPE_PX) handleNext()
        }}
      >
        <MediaView
          url={`/media/${current.s3_key}`}
          title={current.title}
          mediaType={current.media_type}
          className="max-h-full max-w-full rounded-lg object-contain"
        />
        {items.length > 1 && (
          <>
            <button
              aria-label="Previous photo"
              onClick={handlePrev}
              className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white transition-colors hover:bg-black/70 sm:bg-white/10 sm:hover:bg-white/20"
            >
              <ChevronLeft className="h-6 w-6" />
            </button>
            <button
              aria-label="Next photo"
              onClick={handleNext}
              className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white transition-colors hover:bg-black/70 sm:bg-white/10 sm:hover:bg-white/20"
            >
              <ChevronRight className="h-6 w-6" />
            </button>
          </>
        )}
      </div>

      <p className="max-h-[20dvh] min-h-12 overflow-y-auto px-4 py-3 text-center text-sm text-white">{current.title}</p>
    </Modal>
  )
}
