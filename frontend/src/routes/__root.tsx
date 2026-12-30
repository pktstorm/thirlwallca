import { useEffect } from "react"
import { createRootRoute, Outlet, useMatches } from "@tanstack/react-router"
import { Toaster } from "sonner"
import { useUiStore } from "../stores/uiStore"
import { PAGE_TITLES } from "../lib/pageTitle"
import { ConfirmDialog } from "../components/ui/confirm"

export const Route = createRootRoute({
  component: RootLayout,
})

function RootLayout() {
  const theme = useUiStore((s) => s.theme)
  const title = useMatches({ select: (matches) => PAGE_TITLES[matches.at(-1)?.routeId as keyof typeof PAGE_TITLES] })

  useEffect(() => {
    if (title) document.title = `${title} · Thirlwall.ca`
  }, [title])

  return (
    <>
      <Outlet />
      <ConfirmDialog />
      <Toaster
        theme={theme}
        position="top-center"
        richColors
        closeButton
        duration={6000}
        toastOptions={{ className: "text-base!" }}
      />
    </>
  )
}
