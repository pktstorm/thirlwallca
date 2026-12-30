import { createFileRoute, redirect } from "@tanstack/react-router"
import { isSignedIn } from "../lib/session"

export const Route = createFileRoute("/")({
  beforeLoad: async () => {
    throw redirect({ to: (await isSignedIn()) ? "/home" : "/login" })
  },
})
