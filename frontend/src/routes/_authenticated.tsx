import { createFileRoute, Outlet, redirect, useLocation } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { UserPlus, X } from "lucide-react"
import { api } from "../lib/api"
import { isSignedIn } from "../lib/session"
import { LoadState } from "../components/layout/ProblemPage"
import { useAuthStore } from "../stores/authStore"
import { NavSidebar } from "../components/layout/NavSidebar"
import { MobileBottomNav } from "../components/layout/MobileBottomNav"

export const Route = createFileRoute("/_authenticated")({
  beforeLoad: async () => {
    if (!(await isSignedIn())) throw redirect({ to: "/login" })
  },
  component: AuthenticatedLayout,
})

function AuthenticatedLayout() {
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)
  // The tree invites people to find themselves in its own way, and these fill the screen
  const noBanner = useLocation({ select: (l) => /^\/(tree|map|chart)/.test(l.pathname) })
  const [dismissedLinkBanner, setDismissedLinkBanner] = useState(
    () => localStorage.getItem("dismissed_link_banner") === "1",
  )

  const [profileError, setProfileError] = useState<unknown>(null)

  // Bootstrap user profile on mount if not already loaded
  useEffect(() => {
    if (user || profileError) return

    let cancelled = false
    api
      .get("/auth/me")
      .then(({ data }) => {
        if (cancelled) return
        setUser({
          id: data.id,
          email: data.email,
          displayName: data.display_name,
          role: data.role,
          linkedPersonId: data.linked_person_id,
          avatarUrl: data.avatar_url,
        })
      })
      .catch((error: unknown) => {
        // A 401 has already been sent to the sign-in page
        if (!cancelled) setProfileError(error)
      })

    return () => {
      cancelled = true
    }
  }, [user, setUser, profileError])

  const handleDismissBanner = () => {
    setDismissedLinkBanner(true)
    localStorage.setItem("dismissed_link_banner", "1")
  }

  // Without this, everyone would look like a viewer who isn't in the tree
  if (!user && profileError) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-sage-50 p-6 dark:bg-bg-dark">
        <LoadState error={profileError} onRetry={() => setProfileError(null)} what="your account" />
      </main>
    )
  }

  return (
    <>
      <NavSidebar />
      {/* Onboarding banner for users not yet linked to a person */}
      {user && !user.linkedPersonId && !noBanner && !dismissedLinkBanner && (
        <div className="flex items-center justify-center gap-3 border-b border-primary/20 bg-sage-100 px-4 py-1 sm:py-2 dark:border-primary/10 dark:bg-dark-surface">
          <UserPlus className="h-4 w-4 text-primary-dark dark:text-primary shrink-0" />
          <p className="text-sm text-earth-800 dark:text-dark-text">
            Are you in the tree? Find yourself and choose{" "}
            <strong className="text-primary-dark dark:text-primary">&ldquo;This Is Me&rdquo;</strong>.
          </p>
          <button
            onClick={handleDismissBanner}
            aria-label="Hide this message"
            className="p-1 rounded-lg text-sage-400 dark:text-dark-text-muted hover:text-earth-900 dark:hover:text-dark-text hover:bg-sage-100 dark:hover:bg-dark-surface transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {/* Page headers are positioned against this, so they start below the banner. Leaves room for the phone's bottom bar and camera notch */}
      <div className="relative bg-sage-50 pb-(--bar) pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] dark:bg-bg-dark">
        {/* The answer that says who this is also lets the browser load photos */}
        {user ? <Outlet /> : <div className="min-h-page" />}
      </div>
      <MobileBottomNav />
    </>
  )
}
