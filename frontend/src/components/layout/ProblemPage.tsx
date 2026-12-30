import type { ReactNode } from "react"
import { Link, useRouter, type ErrorComponentProps } from "@tanstack/react-router"
import { Loader2 } from "lucide-react"
import { getErrorMessage } from "@/lib/api"
import { usePageTitle } from "@/lib/pageTitle"

const button = "rounded-full px-6 py-3 font-medium transition-colors"
const primary = `${button} bg-primary-dark text-white hover:bg-primary hover:text-earth-900`
const secondary = `${button} bg-sage-100 text-earth-900 hover:bg-sage-200 dark:bg-dark-surface dark:text-dark-text`

function Problem({ title, children, actions }: { title: string; children: ReactNode; actions: ReactNode }) {
  usePageTitle(title)
  return (
    <main className="flex min-h-dvh items-center justify-center bg-sage-50 p-6 dark:bg-bg-dark">
      <div className="max-w-md space-y-4 rounded-2xl bg-white p-8 text-center text-earth-900 shadow-lg dark:bg-dark-card dark:text-dark-text">
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="text-base">{children}</p>
        <div className="flex flex-wrap justify-center gap-3 pt-2">{actions}</div>
      </div>
    </main>
  )
}

export function NotFoundPage() {
  return (
    <Problem title="We can't find that page" actions={<Link to="/" className={primary}>Go to the home page</Link>}>
      The link may be old, or the address may have a typing mistake.
    </Problem>
  )
}

export function CrashPage({ reset }: ErrorComponentProps) {
  const router = useRouter()
  return (
    <Problem
      title="Something went wrong"
      actions={
        <>
          <button className={primary} onClick={() => { reset(); void router.invalidate() }}>Try again</button>
          <a href="/" className={secondary}>Go to the home page</a>
        </>
      }
    >
      This page stopped working. Nothing you had already saved is lost.
    </Problem>
  )
}

/** Shown while a page or section loads, and when it couldn't. */
export function LoadState({ error, onRetry, what }: { error?: unknown; onRetry: () => void; what: string }) {
  if (!error) {
    return (
      <div role="status" className="flex flex-col items-center gap-3 py-16 text-earth-800 dark:text-dark-text">
        <Loader2 className="h-8 w-8 animate-spin text-primary-dark dark:text-primary" />
        Loading {what}…
      </div>
    )
  }
  return (
    <div role="alert" className="mx-auto max-w-md space-y-4 rounded-2xl bg-white p-8 text-center text-earth-900 shadow-sm dark:bg-dark-card dark:text-dark-text">
      <p className="text-lg font-medium">We couldn't load {what}.</p>
      <p>{getErrorMessage(error)}</p>
      <button onClick={onRetry} className={primary}>Try again</button>
    </div>
  )
}
