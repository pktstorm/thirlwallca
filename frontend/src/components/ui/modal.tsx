import type { ReactNode } from "react"
import { Dialog } from "radix-ui"
import { cn } from "../../lib/utils"
import { confirmDiscard } from "./confirm"

/** Its heading. Every Modal needs one, so screen readers can say what opened. */
export const ModalTitle = Dialog.Title
/** Wrap a close or cancel button in this, with asChild. Asks first if there are changes. */
export const ModalClose = Dialog.Close

interface ModalProps {
  onClose: () => void
  /** Something has been typed and not saved, so ask before closing */
  dirty?: boolean
  className?: string
  children: ReactNode
}

/** A window over the page. Keeps the keyboard inside, closes with Escape, and gives focus back after. */
export function Modal({ onClose, dirty = false, className, children }: ModalProps) {
  return (
    <Dialog.Root
      open
      onOpenChange={async (open) => {
        if (!open && (!dirty || (await confirmDiscard()))) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 grid grid-cols-[minmax(0,1fr)] place-items-center overflow-y-auto bg-black/60 p-3 sm:p-4">
          <Dialog.Content
            aria-describedby={undefined}
            // Closing a message in the corner isn't a click outside
            onInteractOutside={(e) => {
              if ((e.target as Element).closest?.("[data-sonner-toaster]")) e.preventDefault()
            }}
            className={cn(
              "relative w-full max-w-md rounded-2xl border border-sage-200 bg-white shadow-xl focus:outline-none dark:border-dark-border dark:bg-dark-card",
              className,
            )}
          >
            {children}
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
