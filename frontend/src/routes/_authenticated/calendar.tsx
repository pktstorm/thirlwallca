import { Fragment, useState, useMemo } from "react"
import { createFileRoute, Link } from "@tanstack/react-router"
import { useQuery } from "@tanstack/react-query"
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Cake, Heart, Clock } from "lucide-react"
import { api } from "../../lib/api"
import { LoadState } from "../../components/layout/ProblemPage"
import { AppHeader } from "../../components/layout/AppHeader"
import { cn } from "../../lib/utils"

export const Route = createFileRoute("/_authenticated/calendar")({
  component: CalendarPage,
})

interface CalendarEvent {
  date: string  // MM-DD
  type: "birthday" | "death_anniversary" | "wedding_anniversary"
  person_name: string
  person_id: string
  year_of_event: number | null
}

const KINDS = {
  birthday: {
    emoji: "🎂", verb: "Born", Icon: Cake, color: "text-blue-500", dot: "bg-blue-500",
    chip: "bg-blue-50 dark:bg-blue-900/20 text-blue-700 dark:text-blue-300",
  },
  wedding_anniversary: {
    emoji: "💒", verb: "Married", Icon: Heart, color: "text-pink-500", dot: "bg-pink-500",
    chip: "bg-pink-50 dark:bg-pink-900/20 text-pink-700 dark:text-pink-300",
  },
  death_anniversary: {
    emoji: "🕯️", verb: "Died", Icon: Clock, color: "text-sage-400", dot: "bg-sage-400",
    chip: "bg-sage-50 dark:bg-dark-surface text-sage-600 dark:text-dark-text-muted",
  },
}

const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]

function CalendarPage() {
  const now = new Date()
  const [month, setMonth] = useState(now.getMonth() + 1) // 1-12
  const [year, setYear] = useState(now.getFullYear())

  const { data: events, error, refetch } = useQuery<CalendarEvent[]>({
    queryKey: ["calendar-events", month, year],
    queryFn: async () => {
      const res = await api.get("/calendar", { params: { month, year } })
      return res.data
    },
  })

  // Group events by day
  const eventsByDay = useMemo(() => {
    const map = new Map<number, CalendarEvent[]>()
    for (const e of events ?? []) {
      const day = Number(e.date.slice(3))
      map.set(day, [...(map.get(day) ?? []), e])
    }
    return map
  }, [events])

  // Calendar grid
  const daysInMonth = new Date(year, month, 0).getDate()
  const firstDayOfWeek = new Date(year, month - 1, 1).getDay() // 0=Sun
  const days = Array.from({ length: daysInMonth }, (_, i) => i + 1)
  const today = now.getDate()
  const isCurrentMonth = month === now.getMonth() + 1 && year === now.getFullYear()

  const prevMonth = () => {
    if (month === 1) { setMonth(12); setYear(year - 1) }
    else setMonth(month - 1)
  }
  const nextMonth = () => {
    if (month === 12) { setMonth(1); setYear(year + 1) }
    else setMonth(month + 1)
  }

  return (
    <div className="min-h-page bg-sage-50 dark:bg-bg-dark">
      <AppHeader />
      <div className="max-w-4xl mx-auto px-4 pt-20 pb-8 sm:pt-24 sm:pb-12">
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-primary/10 mb-4">
            <CalendarIcon className="h-7 w-7 text-primary-dark dark:text-primary" />
          </div>
          <h1 className="text-3xl font-bold text-earth-900 dark:text-dark-text">Family Calendar</h1>
          <p className="text-sage-400 dark:text-dark-text-muted mt-2">Birthdays, anniversaries, and memorial dates.</p>
        </div>

        {/* Month navigation */}
        <div className="flex items-center justify-between mb-6">
          <button onClick={prevMonth} aria-label="Previous month" className="p-2 rounded-lg hover:bg-sage-100 dark:hover:bg-dark-surface text-sage-400 transition-colors">
            <ChevronLeft className="h-5 w-5" />
          </button>
          <h2 className="text-xl font-bold text-earth-900 dark:text-dark-text">
            {MONTH_NAMES[month - 1]} {year}
          </h2>
          <button onClick={nextMonth} aria-label="Next month" className="p-2 rounded-lg hover:bg-sage-100 dark:hover:bg-dark-surface text-sage-400 transition-colors">
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>

        {!events && <LoadState error={error} onRetry={refetch} what="this month" />}

        {/* Calendar grid */}
        <div className="bg-white dark:bg-dark-card rounded-2xl border border-sage-200 dark:border-dark-border overflow-hidden">
          {/* Day headers */}
          <div className="grid grid-cols-7 border-b border-sage-200 dark:border-dark-border">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d} className="py-2 text-center text-xs font-bold uppercase tracking-wider text-sage-400">{d}</div>
            ))}
          </div>

          {/* Day cells */}
          <div className="grid grid-cols-7">
            {/* Empty cells before first day */}
            {Array.from({ length: firstDayOfWeek }).map((_, i) => (
              <div key={`empty-${i}`} className="min-h-14 lg:min-h-[100px] border-b border-r border-sage-100 dark:border-dark-border/30 bg-sage-50/30 dark:bg-dark-surface/20" />
            ))}

            {days.map((day) => {
              const dayEvents = eventsByDay.get(day) ?? []
              const isToday = isCurrentMonth && day === today
              const cell = cn(
                "min-h-14 lg:min-h-[100px] border-b border-r border-sage-100 dark:border-dark-border/30 p-1 lg:p-2",
                isToday && "bg-primary/5",
              )
              const number = (
                <div className={cn(
                  "text-sm font-medium mb-1 max-lg:text-center lg:text-xs",
                  isToday ? "text-primary-dark dark:text-primary font-bold" : "text-sage-400",
                )}>
                  {day}
                </div>
              )

              return (
                <Fragment key={day}>
                  {/* A phone has no room for names, so mark the day and jump to the list below */}
                  {dayEvents.length > 0 ? (
                    <a
                      href={`#day-${day}`}
                      aria-label={`${MONTH_NAMES[month - 1]} ${day}, ${dayEvents.length === 1 ? "1 event" : `${dayEvents.length} events`}`}
                      className={cn(cell, "lg:hidden")}
                    >
                      {number}
                      <span aria-hidden className="flex flex-wrap justify-center gap-0.5">
                        {dayEvents.slice(0, 4).map((e, i) => (
                          <span key={i} className={cn("h-2 w-2 rounded-full", KINDS[e.type].dot)} />
                        ))}
                      </span>
                    </a>
                  ) : (
                    <div className={cn(cell, "lg:hidden")}>{number}</div>
                  )}

                  <div className={cn(cell, "hidden min-w-0 lg:block")}>
                    {number}
                    <div className="space-y-0.5">
                      {dayEvents.slice(0, 3).map((e, i) => (
                        <Link key={i} to="/person/$personId" params={{ personId: e.person_id }} title={e.person_name}
                          className={cn("block text-xs leading-tight truncate rounded px-1 py-0.5", KINDS[e.type].chip)}>
                          {KINDS[e.type].emoji} {e.person_name}
                          {e.year_of_event && ` (${e.year_of_event})`}
                        </Link>
                      ))}
                      {dayEvents.length > 3 && (
                        <a href={`#day-${day}`} className="block text-xs text-sage-400 px-1 hover:underline">+{dayEvents.length - 3} more</a>
                      )}
                    </div>
                  </div>
                </Fragment>
              )
            })}
          </div>
        </div>

        {/* Event list for the month */}
        {events && events.length > 0 && (
          <div className="mt-6 space-y-2">
            <h3 className="text-base font-bold text-earth-900 dark:text-dark-text mb-3">
              All Events in {MONTH_NAMES[month - 1]}
            </h3>
            {[...eventsByDay].sort(([a], [b]) => a - b).map(([day, dayEvents]) => (
              <section key={day} id={`day-${day}`} aria-label={`${MONTH_NAMES[month - 1]} ${day}`}
                className="flex scroll-mt-4 gap-3 rounded-lg border border-sage-200 bg-white px-3 py-2 target:border-primary-dark dark:border-dark-border dark:bg-dark-card dark:target:border-primary">
                <span className="w-6 shrink-0 pt-2.5 text-right text-sm font-bold text-sage-400">{day}</span>
                <ul className="min-w-0 flex-1">
                  {dayEvents.map((e, i) => {
                    const { Icon, color, verb } = KINDS[e.type]
                    return (
                      <li key={i}>
                        <Link to="/person/$personId" params={{ personId: e.person_id }}
                          className="flex items-center gap-3 py-2 text-sm text-earth-900 hover:underline dark:text-dark-text">
                          <Icon className={cn("h-4 w-4 shrink-0", color)} />
                          <span className="min-w-0">
                            {e.person_name}
                            {e.year_of_event && <span className="text-sage-400"> &bull; {verb} {e.year_of_event}</span>}
                          </span>
                        </Link>
                      </li>
                    )
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
