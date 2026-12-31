import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { useQuery } from "@tanstack/react-query"
import { BookOpen, TreePine } from "lucide-react"
import { personQuery, publishedStoryQuery, timelineEventsQuery } from "../../lib/personQueries"
import { usePageTitle } from "../../lib/pageTitle"
import { LoadState } from "../../components/layout/ProblemPage"
import { AppHeader } from "../../components/layout/AppHeader"
import { useAuthStore } from "../../stores/authStore"
import { StoryContent } from "../../components/story/StoryContent"
import { StoryHero } from "../../components/story/StoryHero"
import {
  TimelineSection,
  mapApiTimelineEvent,
} from "../../components/story/TimelineSection"
import { DiscussionPanel } from "../../components/story/DiscussionPanel"
import type { TimelineEventApiResponse } from "../../components/story/TimelineSection"

export const Route = createFileRoute(
  "/_authenticated/person/$personId_/story",
)({
  component: function StoryRoute() {
    return <StoryPage key={Route.useParams().personId} />
  },
})

const mapTimeline = (events: TimelineEventApiResponse[]) => events.map(mapApiTimelineEvent)

// ── Main Page ──

function StoryPage() {
  const { personId } = Route.useParams()
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const canEdit = user?.role === "admin" || user?.role === "editor"

  // ── Fetch person ──
  const {
    data: person,
    isLoading: personLoading,
    error: personErrorObj,
  } = useQuery(personQuery(personId))

  // ── Fetch first published story for this person ──
  const {
    data: story,
    isLoading: storyLoading,
    error: storyError,
    refetch: refetchStory,
  } = useQuery(publishedStoryQuery(personId))

  // ── Fetch timeline events ──
  const {
    data: timelineEvents = [],
    isLoading: timelineLoading,
  } = useQuery({ ...timelineEventsQuery(personId), select: mapTimeline })

  usePageTitle(person && `The life of ${person.preferredName || person.firstName} ${person.lastName}`)

  // ── Loading state ──
  if (personLoading) {
    return (
      <div className="min-h-screen bg-sage-50 dark:bg-bg-dark">
        <AppHeader />
        <div className="flex items-center justify-center h-screen">
          <div className="flex flex-col items-center gap-3">
            <div className="w-10 h-10 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <p className="text-sage-400 dark:text-dark-text-muted text-sm">Loading life story...</p>
          </div>
        </div>
      </div>
    )
  }

  // ── Error state ──
  if (!person) {
    return (
      <div className="min-h-screen bg-sage-50 dark:bg-bg-dark">
        <AppHeader />
        <div className="flex items-center justify-center h-screen">
          <div className="bg-white dark:bg-dark-card rounded-xl border border-sage-200 dark:border-dark-border shadow-sm px-8 py-6 max-w-md text-center space-y-3">
            <p className="text-red-600 font-semibold text-lg">
              Could not load life story
            </p>
            <p className="text-sage-400 dark:text-dark-text-muted text-sm">
              {personErrorObj instanceof Error
                ? personErrorObj.message
                : "The person you are looking for could not be found."}
            </p>
            <button
              onClick={() => navigate({ to: "/tree" })}
              className="mt-2 inline-flex items-center gap-2 bg-primary text-earth-900 font-bold text-sm uppercase tracking-wider px-5 py-2.5 rounded-lg hover:bg-primary-dark hover:text-white transition-colors"
            >
              <TreePine className="h-4 w-4" />
              Back to Tree
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ── Story loading state ──
  const isContentLoading = storyLoading

  return (
    <div className="min-h-screen bg-sage-50 dark:bg-bg-dark">
      {/* Hero */}
      <StoryHero
        person={person}
        storyTitle={story?.title ?? null}
        storySubtitle={story?.subtitle ?? null}
        canEdit={canEdit}
      />

      {/* Main content area */}
      <div className="max-w-7xl mx-auto px-4 py-6 sm:px-6 sm:py-10">
        <div className="flex flex-col lg:flex-row gap-8">
          {/* ── Left column: Story + Timeline (~65%) ── */}
          <div className="flex-1 lg:w-[65%] space-y-10">
            {/* Story content */}
            <section className="space-y-4">
              {isContentLoading && (
                <div className="flex flex-col items-center py-10">
                  <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                  <p className="text-sage-400 dark:text-dark-text-muted text-xs mt-3">Loading story...</p>
                </div>
              )}

              {!story && storyError && <LoadState error={storyError} onRetry={() => void refetchStory()} what="the life story" />}
              {!isContentLoading && !story && !storyError && (
                <div className="parchment-card rounded-xl p-8 text-center">
                  <BookOpen className="h-10 w-10 text-sage-400 dark:text-dark-text-muted mx-auto mb-3" />
                  <p className="text-sage-400 dark:text-dark-text-muted text-sm font-medium">
                    No published story yet
                  </p>
                  <p className="text-sage-400 dark:text-dark-text-muted text-xs mt-1">
                    {canEdit
                      ? "Click \"Edit Story\" to begin writing this person's life story."
                      : "A life story has not been written for this person yet."}
                  </p>
                </div>
              )}

              {!isContentLoading && story && (
                <div className="parchment-card rounded-xl p-6 sm:p-8 shadow-sm">
                  <div>
                    {story.coverImageUrl && (
                      <img
                        src={story.coverImageUrl}
                        alt=""
                        className="mb-6 max-h-96 w-full rounded-lg object-cover"
                        onError={(e) => {
                          e.currentTarget.hidden = true
                        }}
                      />
                    )}
                    <StoryContent content={story.content} />
                  </div>
                </div>
              )}
            </section>

            {/* Timeline */}
            <TimelineSection events={timelineEvents} isLoading={timelineLoading} />
          </div>

          {/* ── Right column: Discussion panel (~35%) ── */}
          <div className="lg:w-[35%] flex-shrink-0">
            <div className="lg:sticky lg:top-6">
              <div className="bg-white/80 dark:bg-dark-card/80 backdrop-blur-sm border border-sage-200 dark:border-dark-border rounded-xl shadow-sm overflow-hidden max-h-[calc(100vh-3rem)]">
                {story ? (
                  <DiscussionPanel storyId={story.id} />
                ) : (
                  <div className="px-5 py-10 text-center">
                    <p className="text-sage-400 dark:text-dark-text-muted text-sm">
                      Discussion will be available once a story is published.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
