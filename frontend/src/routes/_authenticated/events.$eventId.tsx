import { useState } from "react"
import { createFileRoute, Link } from "@tanstack/react-router"
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query"
import { CalendarDays, MapPin, Users, Check, HelpCircle, X, Send, ArrowLeft, Image, MessageCircle } from "lucide-react"
import { api } from "../../lib/api"
import { usePageTitle } from "../../lib/pageTitle"
import { LoadState } from "../../components/layout/ProblemPage"
import { AppHeader } from "../../components/layout/AppHeader"
import { cn } from "../../lib/utils"
import { daysFromNow, formatDay, timeAgo } from "../../lib/dates"

export const Route = createFileRoute("/_authenticated/events/$eventId")({
  component: function EventRoute() {
    return <EventDetailPage key={Route.useParams().eventId} />
  },
})

interface EventDetail {
  id: string; title: string; description: string | null
  event_date: string | null; end_date: string | null
  location_text: string | null; cover_image_url: string | null
  category: string; is_recurring: boolean; recurrence_note: string | null
  organizer_name: string; is_past: boolean; published: boolean
  rsvp_counts: Record<string, number>
  rsvp_list: { user_id: string; user_name: string; status: string; note: string | null }[]
  my_rsvp: { status: string; note: string | null } | null
  photo_count: number; comment_count: number
  photos: { id: string; image_url: string | null; s3_key: string | null; caption: string | null }[]
  comments: { id: string; body: string; author_name: string; created_at: string }[]
}

const RSVP_OPTIONS = [
  { status: "attending", label: "Attending", icon: Check, color: "bg-primary/10 text-primary-dark dark:text-primary border-primary/30" },
  { status: "maybe", label: "Maybe", icon: HelpCircle, color: "bg-amber-50 text-amber-700 border-amber-200" },
  { status: "not_attending", label: "Can't Make It", icon: X, color: "bg-red-50 text-red-600 border-red-200" },
]

function EventDetailPage() {
  const { eventId } = Route.useParams()
  const queryClient = useQueryClient()
  const [commentText, setCommentText] = useState("")

  const { data: event, error, refetch } = useQuery<EventDetail>({
    queryKey: ["event", eventId],
    queryFn: async () => { const res = await api.get(`/events/${eventId}`); return res.data },
  })

  const rsvpMutation = useMutation({
    mutationFn: async (status: string) => {
      await api.post(`/events/${eventId}/rsvp`, { status })
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["event", eventId] }) },
  })

  const commentMutation = useMutation({
    mutationFn: async () => {
      await api.post(`/events/${eventId}/comments`, { body: commentText })
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["event", eventId] })
      setCommentText("")
    },
  })

  usePageTitle(event?.title)

  if (!event) {
    return (
      <div className="min-h-page bg-sage-50 dark:bg-bg-dark">
        <AppHeader />
        <div className="px-4 pt-24">
          <LoadState error={error} onRetry={refetch} what="this event" />
        </div>
      </div>
    )
  }

  const attendingCount = event.rsvp_counts.attending ?? 0
  const maybeCount = event.rsvp_counts.maybe ?? 0

  return (
    <div className="min-h-page bg-sage-50 dark:bg-bg-dark">
      {/* Hero */}
      <div className={cn("relative flex flex-col justify-end bg-gradient-to-br from-primary-darker to-bg-dark pt-20", event.cover_image_url ? "min-h-64 sm:min-h-72" : "sm:min-h-56")}>
        {event.cover_image_url && (
          <>
            <img src={event.cover_image_url} alt="" className="absolute inset-0 h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent" />
          </>
        )}
        <AppHeader hideSearch />
        <div className="relative px-4 pb-6 sm:px-6">
          <div className="max-w-4xl mx-auto">
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-white/70 bg-white/20 backdrop-blur-sm px-2 py-0.5 rounded">{event.category}</span>
              {event.is_recurring && event.recurrence_note && (
                <span className="text-xs text-white/60">{event.recurrence_note}</span>
              )}
              {!event.is_past && event.event_date && (
                <span className="text-xs font-bold text-primary bg-black/30 backdrop-blur-sm px-2 py-0.5 rounded">{daysFromNow(event.event_date)}</span>
              )}
            </div>
            <h1 className="text-2xl sm:text-4xl font-bold text-white">{event.title}</h1>
            <div className="mt-2 flex flex-col gap-x-4 gap-y-1 text-sm text-white/80 sm:flex-row sm:flex-wrap">
              {event.event_date && <span className="flex items-start gap-1.5"><CalendarDays className="mt-0.5 h-4 w-4 shrink-0" /> {formatDay(event.event_date, false, "EEEE, MMMM d, yyyy")}{event.end_date && event.end_date !== event.event_date ? ` \u2013 ${formatDay(event.end_date, false, "EEEE, MMMM d, yyyy")}` : ""}</span>}
              {event.location_text && <span className="flex items-start gap-1.5"><MapPin className="mt-0.5 h-4 w-4 shrink-0" /> {event.location_text}</span>}
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-4 py-8 sm:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main content */}
          <div className="lg:col-span-2 space-y-8">
            {/* Description */}
            {event.description && (
              <div className="bg-white dark:bg-dark-card rounded-xl border border-sage-200 dark:border-dark-border p-6">
                <div className="text-sm text-earth-800 dark:text-dark-text leading-relaxed whitespace-pre-wrap">{event.description}</div>
              </div>
            )}

            {/* Photos */}
            {event.photos.length > 0 && (
              <section>
                <h2 className="text-base font-bold text-earth-900 dark:text-dark-text mb-3 flex items-center gap-2">
                  <Image className="h-4 w-4 text-primary-dark dark:text-primary" /> Photos
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {event.photos.map((p) => (
                    <div key={p.id} className="aspect-square rounded-lg overflow-hidden border border-sage-200 dark:border-dark-border">
                      <img src={p.image_url || (p.s3_key ? `/media/${p.s3_key}` : "")} alt={p.caption ?? ""} className="w-full h-full object-cover" />
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Comments */}
            <section>
              <h2 className="text-base font-bold text-earth-900 dark:text-dark-text mb-3 flex items-center gap-2">
                <MessageCircle className="h-4 w-4 text-primary-dark dark:text-primary" /> Discussion
                {event.comments.length > 0 && <span className="text-xs text-sage-400">({event.comments.length})</span>}
              </h2>

              <div className="space-y-3 mb-4">
                {event.comments.map((c) => (
                  <div key={c.id} className="bg-white dark:bg-dark-card rounded-lg border border-sage-200 dark:border-dark-border p-3">
                    <p className="text-sm text-earth-800 dark:text-dark-text">{c.body}</p>
                    <p className="text-xs text-sage-400 mt-1">{c.author_name} &bull; {timeAgo(c.created_at)}</p>
                  </div>
                ))}
              </div>

              <div className="flex gap-2">
                <input aria-label="Add a comment" type="text" value={commentText} onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Add a comment..."
                  className="min-w-0 flex-1 rounded-lg border border-sage-200 dark:border-dark-border bg-white dark:bg-dark-card px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary-dark/20"
                  onKeyDown={(e) => { if (e.key === "Enter" && commentText.trim() && !commentMutation.isPending) commentMutation.mutate() }}
                />
                <button aria-label="Post comment" onClick={() => commentMutation.mutate()} disabled={!commentText.trim() || commentMutation.isPending}
                  className="px-3 py-2 bg-primary-dark text-white rounded-lg hover:bg-primary hover:text-earth-900 transition-colors disabled:opacity-50">
                  <Send className="h-4 w-4" />
                </button>
              </div>
            </section>
          </div>

          {/* Sidebar */}
          <div className="space-y-6">
            {/* RSVP */}
            {!event.is_past && (
              <div className="bg-white dark:bg-dark-card rounded-xl border border-sage-200 dark:border-dark-border p-4">
                <h3 className="text-sm font-bold text-earth-900 dark:text-dark-text mb-3">Are you going?</h3>
                <div className="space-y-2">
                  {RSVP_OPTIONS.map((opt) => {
                    const Icon = opt.icon
                    const isSelected = event.my_rsvp?.status === opt.status
                    return (
                      <button key={opt.status}
                        onClick={() => rsvpMutation.mutate(opt.status)}
                        className={cn(
                          "w-full flex items-center gap-2 px-3 py-2.5 rounded-lg border text-sm font-medium transition-all",
                          isSelected ? opt.color + " border-current" : "border-sage-200 dark:border-dark-border text-sage-400 hover:text-earth-900 hover:bg-sage-50 dark:hover:bg-dark-surface",
                        )}
                      >
                        <Icon className="h-4 w-4" />
                        {opt.label}
                        {isSelected && <Check className="h-3 w-3 ml-auto" />}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {/* Attendees */}
            {event.rsvp_list.length > 0 && (
              <div className="bg-white dark:bg-dark-card rounded-xl border border-sage-200 dark:border-dark-border p-4">
                <h3 className="text-sm font-bold text-earth-900 dark:text-dark-text mb-3 flex items-center gap-2">
                  <Users className="h-4 w-4 text-primary-dark dark:text-primary" />
                  {attendingCount} attending{maybeCount > 0 ? `, ${maybeCount} maybe` : ""}
                </h3>
                <div className="space-y-1.5">
                  {event.rsvp_list.filter((r) => r.status === "attending").map((r) => (
                    <div key={r.user_id} className="flex items-center gap-2">
                      <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center text-xs font-bold text-primary-dark dark:text-primary">
                        {r.user_name.split(" ").map((n) => n[0]).join("").slice(0, 2)}
                      </div>
                      <span className="text-xs text-earth-900 dark:text-dark-text">{r.user_name}</span>
                      {r.note && <span className="text-xs text-sage-400 italic">{r.note}</span>}
                    </div>
                  ))}
                  {event.rsvp_list.filter((r) => r.status === "maybe").map((r) => (
                    <div key={r.user_id} className="flex items-center gap-2 opacity-60">
                      <div className="w-6 h-6 rounded-full bg-amber-50 flex items-center justify-center text-xs font-bold text-amber-700">
                        {r.user_name.split(" ").map((n) => n[0]).join("").slice(0, 2)}
                      </div>
                      <span className="text-xs text-earth-900 dark:text-dark-text">{r.user_name}</span>
                      <span className="text-xs text-amber-800">maybe</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Organizer */}
            <div className="text-xs text-sage-400">
              Organized by {event.organizer_name}
            </div>

            <Link to="/events" className="flex items-center gap-2 text-sm text-sage-400 hover:text-primary-dark dark:hover:text-primary transition-colors">
              <ArrowLeft className="h-4 w-4" /> Back to all events
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}
