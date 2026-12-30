import { MutationCache, QueryClient } from "@tanstack/react-query"
import axios from "axios"
import { toast } from "sonner"
import { api, getErrorMessage, NotAvailableError } from "./api"

declare module "@tanstack/react-query" {
  interface Register {
    /** showsError: the page explains a failure itself, so don't also pop one up. */
    mutationMeta: { showsError?: boolean }
  }
}

export const queryClient = new QueryClient({
  // No save may fail quietly
  mutationCache: new MutationCache({
    onError: (error, _variables, _context, mutation) => {
      if (!mutation.meta?.showsError) toast.error(getErrorMessage(error))
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5,
      // Asking again won't help when the answer was "no such person"
      retry: (failures, error) => {
        const status = axios.isAxiosError(error) ? error.response?.status : undefined
        return failures < 2 && !(status && status < 500) && !(error instanceof NotAvailableError)
      },
    },
  },
})

/**
 * After anything is saved, everything on screen is loaded again and the rest is
 * refreshed when next opened. One name can appear in the tree, the map, search,
 * the calendar and the home page, and a list of who to tell was always missing one.
 */
let refresh: ReturnType<typeof setTimeout> | undefined
api.interceptors.response.use((response) => {
  const { method, url } = response.config
  if (method !== "get" && !url?.endsWith("/upload-url")) {
    clearTimeout(refresh)
    refresh = setTimeout(() => void queryClient.invalidateQueries(), 150)
  }
  return response
})
