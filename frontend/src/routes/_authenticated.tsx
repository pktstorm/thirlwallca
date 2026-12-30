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
  // The tree invites people to find themselves in its own way
  const onTree = useLocation({ select: (l) => l.pathname.startsWith("/tree") })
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
      {user && !user.linkedPersonId && !onTree && !dismissedLinkBanner && (
        <div className="fixed top-0 left-0 right-0 z-50 bg-primary/10 dark:bg-primary/5 border-b border-primary/20 dark:border-primary/10 px-4 py-2.5 flex items-center justify-center gap-3">
          <UserPlus className="h-4 w-4 text-primary-dark dark:text-primary shrink-0" />
          <p className="text-sm text-earth-800 dark:text-dark-text">
            Find yourself in the family tree and click{" "}
            <strong className="text-primary-dark dark:text-primary">&ldquo;This Is Me&rdquo;</strong>{" "}
            on your profile to unlock personalized features.
          </p>
          <button
            onClick={handleDismissBanner}
            className="p-1 rounded-lg text-sage-400 dark:text-dark-text-muted hover:text-earth-900 dark:hover:text-dark-text hover:bg-sage-100 dark:hover:bg-dark-surface transition-colors shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      <Outlet />
      <MobileBottomNav />
    </>
  )
}
