import { useEffect } from "react"
import type { FileRouteTypes } from "@/routeTree.gen"

const SITE = "Thirlwall.ca"

/** What browser tabs, history and screen readers call each page. */
export const PAGE_TITLES: Partial<Record<FileRouteTypes["id"], string>> = {
  "/login": "Sign in",
  "/request-access": "Request access",
  "/setup-link": "Get a password link",
  "/onboard": "Welcome",
  "/change-password": "Choose a password",
  "/_authenticated/home": "Home",
  "/_authenticated/tree/": "Family tree",
  "/_authenticated/tree/$personId": "Family tree",
  "/_authenticated/tree/everyone": "Everyone",
  "/_authenticated/chart": "Family chart",
  "/_authenticated/map": "Map",
  "/_authenticated/search": "Find people",
  "/_authenticated/related": "How are we related?",
  "/_authenticated/stats": "Family statistics",
  "/_authenticated/calendar": "Calendar",
  "/_authenticated/questions": "Ask the family",
  "/_authenticated/research": "Research",
  "/_authenticated/traditions": "Recipes and traditions",
  "/_authenticated/media": "Photos and files",
  "/_authenticated/events/": "Events",
  "/_authenticated/events/new": "New event",
  "/_authenticated/family-stories/": "Family stories",
  "/_authenticated/family-stories/new": "New story",
  "/_authenticated/person/$personId_/story-edit": "Edit life story",
  "/_authenticated/settings": "Settings",
  "/_authenticated/admin": "Admin",
}

/** For pages named after what they show. The others come from PAGE_TITLES. */
export function usePageTitle(title: string | null | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · ${SITE}` : SITE
  }, [title])
}
