import axios from "axios"
import { fetchAuthSession } from "aws-amplify/auth"
import { API_URL } from "./constants"

export const api = axios.create({
  baseURL: API_URL,
  headers: {
    "Content-Type": "application/json",
  },
})

api.interceptors.request.use(async (config) => {
  let session
  try {
    session = await fetchAuthSession()
  } catch {
    // The session couldn't be renewed. Asking without it would look like being signed out.
    throw new axios.AxiosError("Couldn't renew the session", axios.AxiosError.ERR_NETWORK, config)
  }
  const token = session.tokens?.idToken?.toString()
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

export class NotAvailableError extends Error {
  constructor() {
    super("You don't have access to that, or it no longer exists.")
  }
}

api.interceptors.response.use(
  (response) => {
    // CloudFront swaps API 403s and 404s for the app's own page with a 200, so
    // without this check a refused change would look like it had worked.
    if (String(response.headers["content-type"] ?? "").includes("text/html")) {
      return Promise.reject(new NotAvailableError())
    }
    return response
  },
  async (error) => {
    if (error.response?.status === 401) {
      window.location.href = "/login"
    }
    return Promise.reject(error)
  }
)

/** What to tell someone when a request fails: the API's own explanation if it gave one. */
export function getErrorMessage(error: unknown, fallback = "Something went wrong. Please try again."): string {
  if (axios.isAxiosError(error)) {
    if (!error.response) return "Couldn't reach the server. Check your connection and try again."
    const detail: unknown = error.response.data?.detail
    if (typeof detail === "string") return detail
    if (Array.isArray(detail) && typeof detail[0]?.msg === "string") {
      const field = String(detail[0].loc?.at(-1) ?? "").replaceAll("_", " ")
      return `${field ? `${field[0]!.toUpperCase()}${field.slice(1)}: ` : ""}${detail[0].msg}`
    }
    return fallback
  }
  return error instanceof Error && error.message ? error.message : fallback
}
