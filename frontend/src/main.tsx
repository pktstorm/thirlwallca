import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { RouterProvider, createRouter } from "@tanstack/react-router"
import { QueryClientProvider } from "@tanstack/react-query"
import { routeTree } from "./routeTree.gen"
import { CrashPage, NotFoundPage } from "./components/layout/ProblemPage"
import { queryClient } from "./lib/queryClient"
import "./lib/amplify"
import "./index.css"

const router = createRouter({
  routeTree,
  defaultNotFoundComponent: NotFoundPage,
  defaultErrorComponent: CrashPage,
  scrollRestoration: true,
})

// After an update, a page left open asks for files that are no longer there.
// Loading it again gets the new ones; the timer stops that repeating forever.
window.addEventListener("vite:preloadError", (event) => {
  const last = Number(sessionStorage.getItem("reloaded-for-update") ?? 0)
  if (Date.now() - last < 60_000) return
  sessionStorage.setItem("reloaded-for-update", String(Date.now()))
  event.preventDefault()
  window.location.reload()
})

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>
)
