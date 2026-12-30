import { useCallback, useEffect } from "react"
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

export function PhotoLightbox({ items, currentIndex, onClose, onNavigate }: PhotoLightboxProps) {
  const current = items[currentIndex]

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
    <Modal onClose={onClose} className="fixed inset-0 flex max-w-none items-center justify-center rounded-none border-0 bg-black/90 dark:bg-black/90">
      <ModalTitle className="sr-only">{current.title ?? "Photo"}</ModalTitle>
      <div className="absolute inset-0" onClick={onClose} />
      {/* Close button */}
      <ModalClose aria-label="Close"
        className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors z-10">
            <X className="h-5 w-5" />
          </ModalClose>

      {/* Counter */}
      <div className="absolute top-4 left-1/2 -translate-x-1/2 text-white/60 text-sm">
        {currentIndex + 1} / {items.length}
      </div>

      {/* Prev button */}
      {items.length > 1 && (
        <button aria-label="Previous photo"
          onClick={handlePrev}
          className="absolute left-4 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors z-10"
        >
          <ChevronLeft className="h-6 w-6" />
        </button>
      )}

      {/* Image */}
      <MediaView
        url={`/media/${current.s3_key}`}
        title={current.title}
        mediaType={current.media_type}
        className="relative max-w-[90vw] max-h-[85vh] object-contain rounded-lg"
      />

      {/* Next button */}
      {items.length > 1 && (
        <button aria-label="Next photo"
          onClick={handleNext}
          className="absolute right-4 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors z-10"
        >
          <ChevronRight className="h-6 w-6" />
        </button>
      )}

      {/* Caption */}
      {current.title && (
        <div className="absolute bottom-6 left-1/2 -translate-x-1/2 text-white text-sm bg-black/50 backdrop-blur-sm px-4 py-2 rounded-lg">
          {current.title}
        </div>
      )}
    </Modal>
  )
}
