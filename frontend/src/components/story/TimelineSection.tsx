import { Clock, Calendar } from "lucide-react"
import { formatDay } from "../../lib/dates"

// ── API response type (snake_case) ──

export interface TimelineEventApiResponse {
  id: string
  person_id: string
  title: string
  description: string | null
  event_date: string | null
  event_date_approx: boolean
  event_type: string
  icon: string | null
  media_id: string | null
  audio_s3_key: string | null
  sort_order: number
  created_at: string
  updated_at: string
}

export interface TimelineEvent {
  id: string
  personId: string
  title: string
  description: string | null
  eventDate: string | null
  eventDateApprox: boolean
  eventType: string
  icon: string | null
  mediaId: string | null
  audioS3Key: string | null
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export function mapApiTimelineEvent(data: TimelineEventApiResponse): TimelineEvent {
  return {
    id: data.id,
    personId: data.person_id,
    title: data.title,
    description: data.description,
    eventDate: data.event_date,
    eventDateApprox: data.event_date_approx,
    eventType: data.event_type,
    icon: data.icon,
    mediaId: data.media_id,
    audioS3Key: data.audio_s3_key,
    sortOrder: data.sort_order,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  }
}

// ── Helpers ──

// ── Props ──

interface TimelineSectionProps {
  events: TimelineEvent[]
  isLoading: boolean
}

export function TimelineSection({ events, isLoading }: TimelineSectionProps) {
  if (isLoading) {
    return (
      <section className="space-y-4">
        <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-sage-600 dark:text-dark-text-muted">
          <Clock className="h-4 w-4" />
          Life Timeline
        </h3>
        <div className="flex flex-col items-center py-10">
          <div className="w-8 h-8 border-2 border-primary dark:border-primary border-t-transparent rounded-full animate-spin" />
          <p className="text-sage-400 dark:text-dark-text-muted text-xs mt-3">Loading timeline...</p>
        </div>
      </section>
    )
  }

  if (events.length === 0) {
    return (
      <section className="space-y-4">
        <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-sage-600 dark:text-dark-text-muted">
          <Clock className="h-4 w-4" />
          Life Timeline
        </h3>
        <div className="parchment-card rounded-xl p-8 text-center">
          <Clock className="h-10 w-10 text-sage-400 dark:text-dark-text-muted mx-auto mb-3" />
          <p className="text-sage-400 dark:text-dark-text-muted text-sm font-medium">
            No timeline events recorded yet
          </p>
          <p className="text-sage-400 dark:text-dark-text-muted text-xs mt-1">
            Life events will appear here as they are added.
          </p>
        </div>
      </section>
    )
  }

  return (
    <section className="space-y-6">
      <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-sage-600 dark:text-dark-text-muted">
        <Clock className="h-4 w-4" />
        Life Timeline
      </h3>

      <div className="relative">
        {/* Down the left on a phone, down the middle where there is room for two sides */}
        <div className="absolute left-2 top-0 bottom-0 w-0.5 -translate-x-1/2 bg-primary/30 md:left-1/2 dark:bg-primary/20" />

        <div className="space-y-4 md:space-y-8">
          {events.map((event, index) => {
            const dateDisplay = formatDay(event.eventDate, event.eventDateApprox, "MMM d, yyyy")

            return (
              <div key={event.id} className={`relative pl-8 md:w-1/2 ${index % 2 === 0 ? "md:pl-0 md:pr-10" : "md:ml-auto md:pl-10"}`}>
                <div
                  className={`absolute left-2 top-4 z-10 h-4 w-4 -translate-x-1/2 rounded-full border-[3px] border-parchment bg-primary shadow-sm dark:border-dark-surface ${index % 2 === 0 ? "md:left-full" : "md:left-0"}`}
                />
                <div className="parchment-card rounded-xl p-4 shadow-sm">
                  {dateDisplay && (
                    <div className="flex items-center gap-1.5 mb-2">
                      <Calendar className="h-3 w-3 text-primary-dark dark:text-primary" />
                      <span className="text-xs font-semibold text-primary-dark dark:text-primary">{dateDisplay}</span>
                    </div>
                  )}
                  <h4 className="font-serif text-base font-semibold text-earth-900 dark:text-dark-text leading-snug">
                    {event.title}
                  </h4>
                  {event.description && (
                    <p className="text-sm text-earth-800/80 dark:text-dark-text-muted leading-relaxed mt-1.5">
                      {event.description}
                    </p>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
