import { createFileRoute, Link } from "@tanstack/react-router"
import { useState } from "react"
import { ArrowLeft, Loader2, Mail, MailCheck } from "lucide-react"
import { api } from "../lib/api"

export const Route = createFileRoute("/setup-link")({
  component: SetupLinkPage,
  validateSearch: (search: Record<string, unknown>): { email?: string } => ({
    email: typeof search.email === "string" ? search.email : undefined,
  }),
})

/** For people who were approved but have no password yet, and for forgotten passwords. */
function SetupLinkPage() {
  const { email: prefill } = Route.useSearch()
  const [email, setEmail] = useState(prefill ?? "")
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle")

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setStatus("sending")
    try {
      await api.post("/auth/setup-link", { email: email.trim() })
      setStatus("sent")
    } catch {
      setStatus("error")
    }
  }

  return (
    <div className="relative min-h-screen w-full overflow-hidden flex items-center justify-center">
      <img
        src="https://images.unsplash.com/photo-1448375240586-882707db888b?w=1920&q=80"
        alt=""
        className="absolute inset-0 z-0 h-full w-full object-cover"
      />
      <div className="absolute inset-0 z-[1] bg-bg-dark/70" />

      <main className="relative z-10 w-full max-w-md px-4 py-12">
        <div className="mb-8 flex flex-col items-center text-center">
          <img src="/logo.png" alt="Thirlwall Family Crest" className="mb-4 h-24 w-auto drop-shadow-lg" />
          <p className="text-4xl font-bold text-white drop-shadow-lg">Thirlwall.ca</p>
        </div>

        <div className="glass-card rounded-xl p-8">
          {status === "sent" ? (
            <div className="text-center" role="status">
              <MailCheck className="mx-auto h-10 w-10 text-primary-dark dark:text-primary" />
              <h1 className="mt-3 text-2xl font-semibold text-gray-900 dark:text-dark-text">Check your email</h1>
              <p className="mt-2 text-base text-gray-600 dark:text-dark-text-muted">
                If <strong>{email.trim()}</strong> has been approved, a link to create your password is on its way.
                It can take a few minutes, so check your spam folder too.
              </p>
              <p className="mt-3 text-base text-gray-600 dark:text-dark-text-muted">
                Nothing after that? Ask the family member who runs the site. They can send you the link directly.
              </p>
            </div>
          ) : (
            <>
              <h1 className="text-2xl font-semibold text-gray-900 dark:text-dark-text">Create or reset your password</h1>
              <p className="mt-2 text-base text-gray-600 dark:text-dark-text-muted">
                Enter the email address you signed up with and we'll send you a link to choose a password.
              </p>
              {status === "error" && (
                <p role="alert" className="mt-4 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-sm text-red-700 dark:text-red-400">
                  We couldn't reach the server. Please try again in a moment.
                </p>
              )}
              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="email" className="mb-1.5 block text-sm font-medium text-gray-700 dark:text-dark-text-muted">
                    Email address
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                    <input
                      id="email"
                      type="email"
                      autoComplete="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className="w-full rounded-lg border border-gray-200 dark:border-dark-border bg-white dark:bg-dark-surface py-3 pl-10 pr-4 text-base text-gray-900 dark:text-dark-text placeholder:text-gray-400 focus:border-primary-dark focus:outline-none focus:ring-2 focus:ring-primary-dark/20"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={status === "sending"}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-primary-dark py-3 text-base font-semibold text-white transition-colors hover:bg-primary hover:text-gray-900 disabled:opacity-60"
                >
                  {status === "sending" && <Loader2 className="h-4 w-4 animate-spin" />}
                  Email me a link
                </button>
              </form>
            </>
          )}
          <Link
            to="/login"
            className="mt-6 inline-flex items-center gap-2 text-sm font-medium text-primary-dark dark:text-primary hover:underline"
          >
            <ArrowLeft className="h-4 w-4" /> Back to sign in
          </Link>
        </div>
      </main>
    </div>
  )
}
