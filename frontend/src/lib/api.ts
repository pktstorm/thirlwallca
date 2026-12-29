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
  try {
    const session = await fetchAuthSession()
    const token = session.tokens?.idToken?.toString()
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
  } catch {
    // No session — request will go without auth header
  }
  return config
})

api.interceptors.response.use(
  (response) => {
    // CloudFront swaps API 403s and 404s for the app's own page with a 200, so
    // without this check a refused change would look like it had worked.
    if (String(response.headers["content-type"] ?? "").includes("text/html")) {
      return Promise.reject(new Error("You don't have access to that, or it no longer exists."))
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
