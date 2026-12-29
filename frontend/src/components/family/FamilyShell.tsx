import type { ReactNode } from "react"
import { AppHeader } from "../layout/AppHeader"

/** Full-screen frame shared by every tree page, with its loading and error states. */
export function FamilyShell({ children }: { children: ReactNode }) {
  return (
    <div className="relative isolate h-dvh w-screen overflow-hidden bg-[#e6f3ee] dark:bg-bg-dark">
      <AppHeader hideSearch />
      {children}
    </div>
  )
}

export function FamilyMessage({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full items-center justify-center p-6 text-center">
      <div className="max-w-md space-y-4 rounded-2xl bg-white/90 p-8 text-lg text-earth-900 shadow-lg dark:bg-dark-card dark:text-white">{children}</div>
    </div>
  )
}

export function FamilyLoading() {
  return (
    <div role="status" className="flex h-full flex-col items-center justify-center gap-4 text-lg text-earth-800 dark:text-sage-100">
      <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary-dark border-t-transparent dark:border-primary dark:border-t-transparent" />
      Gathering the family…
    </div>
  )
}

export function FamilyError({ onRetry }: { onRetry: () => void }) {
  return (
    <FamilyMessage>
      <p>We couldn't load the family tree just now.</p>
      <button onClick={onRetry} className="rounded-full bg-primary-dark px-6 py-3 font-medium text-white hover:bg-primary hover:text-earth-900">
        Try again
      </button>
    </FamilyMessage>
  )
}
