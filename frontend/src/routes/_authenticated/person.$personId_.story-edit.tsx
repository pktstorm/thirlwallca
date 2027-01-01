import { useEffect, useRef, useState } from "react"
import { createFileRoute, Link } from "@tanstack/react-router"
import { useMutation, useQuery } from "@tanstack/react-query"
import { ArrowLeft, Check, Eye, Image, Loader2, Save } from "lucide-react"
import { toast } from "sonner"
import { api } from "../../lib/api"
import { mapApiStory, personQuery, type StoryApiResponse } from "../../lib/personQueries"
import { toDocument } from "../../lib/storyContent"
import { AppHeader } from "../../components/layout/AppHeader"
import { EditorsOnly } from "../../components/layout/EditorsOnly"
import { GrowingInput } from "../../components/ui/growing-input"
import { LoadState } from "../../components/layout/ProblemPage"
import { StoryTextEditor } from "../../components/story/StoryTextEditor"
import { useUnsavedWarning } from "../../lib/useUnsavedWarning"
import type { Story } from "../../types/story"

export const Route = createFileRoute("/_authenticated/person/$personId_/story-edit")({
  component: () => (
    <EditorsOnly>
      <StoryEditorPage />
    </EditorsOnly>
  ),
})

const AUTOSAVE_MS = 3000
const RETRY_MS = 30_000

function StoryEditorPage() {
  const { personId } = Route.useParams()
  const person = useQuery(personQuery(personId))
  const story = useQuery({
    queryKey: ["stories", personId, "edit"],
    queryFn: async () => {
      const { data } = await api.get<StoryApiResponse[]>("/stories", { params: { person_id: personId } })
      // The one readers see, if there is one
      const current = data.find((s) => s.published) ?? data[0]
      return current ? mapApiStory(current) : null
    },
    gcTime: 0, // never start from an old copy
  })

  return (
    <div className="min-h-page bg-sage-50 dark:bg-bg-dark">
      <AppHeader />
      <main className="mx-auto max-w-4xl px-4 pb-16 pt-24 sm:px-6">
        {person.data && story.data !== undefined ? (
          <StoryForm
            key={personId}
            personId={personId}
            personName={`${person.data.preferredName || person.data.firstName} ${person.data.lastName}`}
            story={story.data}
          />
        ) : (
          <LoadState
            error={person.error ?? story.error}
            onRetry={() => {
              void person.refetch()
              void story.refetch()
            }}
            what="this story"
          />
        )}
      </main>
    </div>
  )
}

const toForm = (story: Story | null) => ({
  title: story?.title ?? "",
  subtitle: story?.subtitle ?? "",
  coverImageUrl: story?.coverImageUrl ?? "",
  content: toDocument(story?.content),
  published: story?.published ?? false,
})
type Form = ReturnType<typeof toForm>

function StoryForm({ personId, personName, story }: { personId: string; personName: string; story: Story | null }) {
  const [form, setForm] = useState(() => toForm(story))
  const [saved, setSaved] = useState(form)
  const storyId = useRef(story?.id)
  const set = (change: Partial<Form>) => setForm((f) => ({ ...f, ...change }))

  const dirty = form !== saved
  const hasTitle = !!form.title.trim()

  const { mutate: save, isPending, isError } = useMutation({
    // One at a time, so a first save can't make two stories
    scope: { id: `story-${personId}` },
    meta: { showsError: true },
    mutationFn: async (form: Form) => {
      const body = {
        title: form.title.trim(),
        subtitle: form.subtitle.trim() || null,
        content: form.content,
        cover_image_url: form.coverImageUrl.trim() || null,
        published: form.published,
      }
      if (storyId.current) await api.put(`/stories/${storyId.current}`, body)
      else storyId.current = (await api.post<StoryApiResponse>("/stories", { ...body, person_ids: [personId] })).data.id
    },
    onSuccess: (_, form) => setSaved(form),
  })

  // Drafts save themselves. What the family can already see changes only when asked.
  const autosave = dirty && hasTitle && !form.published && !saved.published && !isPending
  useEffect(() => {
    if (!autosave) return
    const timer = setTimeout(() => save(form), isError ? RETRY_MS : AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [autosave, form, isError, save])

  useUnsavedWarning(dirty)

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/person/$personId"
          params={{ personId }}
          className="inline-flex items-center gap-2 text-sm font-medium text-sage-500 transition-colors hover:text-primary-dark dark:hover:text-primary"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to {personName}
        </Link>
        {saved.published && !dirty && (
          <Link
            to="/person/$personId/story"
            params={{ personId }}
            className="inline-flex items-center gap-2 text-sm font-medium text-primary-dark hover:underline dark:text-primary"
          >
            <Eye className="h-4 w-4" />
            See the page
          </Link>
        )}
      </div>

      <h1 className="sr-only">The life story of {personName}</h1>

      <GrowingInput
        label="Story title"
        value={form.title}
        onChange={(title) => set({ title })}
        placeholder="Story title"
        className="w-full border-0 border-b-2 border-sage-200 bg-transparent pb-3 font-serif text-2xl font-bold text-earth-900 placeholder-sage-400 transition-colors focus:border-primary focus:outline-none sm:text-4xl dark:border-dark-border dark:text-dark-text"
      />

      <GrowingInput
        label="Subtitle (optional)"
        value={form.subtitle}
        onChange={(subtitle) => set({ subtitle })}
        placeholder="Subtitle (optional)"
        className="w-full border-0 border-b border-sage-200 bg-transparent pb-2 pt-1 font-serif text-xl text-earth-800 placeholder-sage-400 transition-colors focus:border-primary focus:outline-none dark:border-dark-border dark:text-dark-text"
      />

      <StoryTextEditor initial={form.content} onChange={(content) => set({ content })} />

      <div className="space-y-3">
        <label htmlFor="story-cover" className="flex items-center gap-2 text-sm font-semibold text-earth-900 dark:text-dark-text">
          <Image className="h-4 w-4" />
          Web address of a cover picture (optional)
        </label>
        <input
          id="story-cover"
          type="url"
          value={form.coverImageUrl}
          onChange={(e) => set({ coverImageUrl: e.target.value })}
          placeholder="https://example.com/image.jpg"
          className="w-full rounded-lg border border-sage-200 bg-white px-4 py-3 text-sm text-earth-900 placeholder-sage-400 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary dark:border-dark-border dark:bg-dark-surface dark:text-dark-text"
        />
        {form.coverImageUrl && (
          <img
            key={form.coverImageUrl}
            src={form.coverImageUrl}
            alt="The cover picture"
            className="h-56 w-full rounded-xl object-cover"
            onError={(e) => {
              e.currentTarget.hidden = true
            }}
          />
        )}
      </div>

      <label className="flex cursor-pointer items-center gap-4 rounded-xl border border-sage-200 bg-white px-5 py-4 dark:border-dark-border dark:bg-dark-card">
        <input
          type="checkbox"
          checked={form.published}
          onChange={(e) => set({ published: e.target.checked })}
          className="h-5 w-5 flex-shrink-0 accent-primary-dark"
        />
        <span>
          <span className="block text-sm font-semibold text-earth-900 dark:text-dark-text">Show this story to the family</span>
          <span className="block text-sm text-sage-500">Until then it's a draft, saved as you write. Once it's shown, changes wait until you press Save.</span>
        </span>
      </label>

      <div className="sticky bottom-[calc(var(--bar)+1rem)] flex items-center justify-end gap-4 rounded-xl border border-sage-200 bg-white px-5 py-3 shadow-lg dark:border-dark-border dark:bg-dark-card">
        <p role="status" className="mr-auto text-sm text-sage-500">
          {isPending ? (
            "Saving…"
          ) : !hasTitle && dirty ? (
            "Add a title to save"
          ) : isError ? (
            "Not saved"
          ) : dirty ? (
            "Changes not saved yet"
          ) : storyId.current ? (
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-4 w-4" /> {saved.published ? "Saved, and shown to the family" : "Draft saved"}
            </span>
          ) : null}
        </p>
        <button
          type="button"
          onClick={() => save(form, { onSuccess: () => toast.success("Story saved") })}
          disabled={isPending || !dirty || !hasTitle}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-bold text-earth-900 transition-colors hover:bg-primary-dark hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          Save
        </button>
      </div>
    </div>
  )
}
