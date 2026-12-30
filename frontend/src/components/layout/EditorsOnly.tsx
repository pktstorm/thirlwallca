import type { ReactNode } from "react"
import { Link } from "@tanstack/react-router"
import { useAuthStore } from "../../stores/authStore"
import { AppHeader } from "./AppHeader"

/** For forms a viewer would fill in only to have refused. */
export function EditorsOnly({ children }: { children: ReactNode }) {
  const role = useAuthStore((s) => s.user?.role)
  if (role !== "viewer") return role ? children : null
  return (
    <div className="min-h-screen bg-sage-50 dark:bg-bg-dark">
      <AppHeader />
      <main className="mx-auto max-w-md space-y-4 px-4 pt-32 text-center">
        <h1 className="text-2xl font-bold text-earth-900 dark:text-dark-text">Only editors can add this</h1>
        <p className="text-sage-500">You can still share memories, comments and questions. To add more, ask whoever invited you to make you an editor.</p>
        <Link to="/home" className="inline-block rounded-full bg-primary-dark px-6 py-3 font-medium text-white hover:bg-primary hover:text-earth-900">
          Go to the home page
        </Link>
      </main>
    </div>
  )
}
