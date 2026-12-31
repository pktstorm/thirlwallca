import { useCallback, useEffect, useMemo, useState } from "react"
import { createFileRoute, useNavigate } from "@tanstack/react-router"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import {
  Search,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
} from "lucide-react"
import { api } from "../../lib/api"
import { useSearchStore } from "../../stores/searchStore"
import { AppHeader } from "../../components/layout/AppHeader"
import { Breadcrumbs } from "../../components/layout/Breadcrumbs"
import { FilterSidebar } from "../../components/search/FilterSidebar"
import {
  PersonCardGrid,
  type PersonCardData,
} from "../../components/search/PersonCardGrid"

interface SearchParams {
  q?: string
}

export const Route = createFileRoute("/_authenticated/search")({
  validateSearch: (search: Record<string, unknown>): SearchParams => ({
    q: typeof search.q === "string" ? search.q : undefined,
  }),
  component: SearchPage,
})

type SortOption =
  | "relevance"
  | "name_asc"
  | "name_desc"
  | "birth_asc"
  | "birth_desc"

interface PersonResponse {
  id: string
  first_name: string
  last_name: string
  middle_name: string | null
  maiden_name: string | null
  suffix: string | null
  gender: string
  birth_date: string | null
  death_date: string | null
  birth_date_approx: boolean
  death_date_approx: boolean
  is_living: boolean
  bio: string | null
  occupation: string | null
  profile_photo_url: string | null
  created_at: string
  updated_at: string
  story_count: number
  media_count: number
  timeline_event_count: number
}

function toPersonCardData(p: PersonResponse): PersonCardData {
  return {
    id: p.id,
    firstName: p.first_name,
    lastName: p.last_name,
    middleName: p.middle_name,
    maidenName: p.maiden_name,
    suffix: p.suffix,
    gender: p.gender,
    birthDate: p.birth_date,
    birthDateApprox: p.birth_date_approx,
    deathDate: p.death_date,
    deathDateApprox: p.death_date_approx,
    isLiving: p.is_living,
    bio: p.bio,
    occupation: p.occupation,
    profilePhotoUrl: p.profile_photo_url,
    storyCount: p.story_count,
    mediaCount: p.media_count,
    eventCount: p.timeline_event_count,
  }
}

const PAGE_SIZE = 50

function SearchPage() {
  const navigate = useNavigate()
  const { q } = Route.useSearch()

  // Search store
  const query = useSearchStore((s) => s.query)
  const filters = useSearchStore((s) => s.filters)
  const setQuery = useSearchStore((s) => s.setQuery)
  const setFilter = useSearchStore((s) => s.setFilter)
  const resetFilters = useSearchStore((s) => s.resetFilters)

  // Local UI state
  const [inputValue, setInputValue] = useState(q ?? "")
  const [sortBy, setSortBy] = useState<SortOption>("relevance")
  const [page, setPage] = useState(0)
  const [filterSidebarOpen, setFilterSidebarOpen] = useState(false)

  // Sync URL param -> store on mount / URL change
  useEffect(() => {
    if ((q ?? "") !== query) {
      setQuery(q ?? "")
      setInputValue(q ?? "")
    }
  }, [q, query, setQuery])

  // Back to the first page when anything about the search changes
  useEffect(() => {
    setPage(0)
  }, [query, filters, sortBy])

  const searchParams = useMemo(() => {
    const params = new URLSearchParams({ sort: sortBy, skip: String(page * PAGE_SIZE), limit: String(PAGE_SIZE) })
    if (query) params.set("q", query)
    for (const place of filters.places) params.append("place", place)
    for (const occupation of filters.occupations) params.append("occupation", occupation)
    // Not while a year is still being typed
    if (filters.eraFrom && filters.eraFrom >= 1000) params.set("born_from", String(Math.min(filters.eraFrom, 9998)))
    if (filters.eraTo && filters.eraTo >= 1000) params.set("born_to", String(Math.min(filters.eraTo, 9998)))
    return params
  }, [query, filters, sortBy, page])

  const searching =
    !!query || filters.places.length > 0 || filters.occupations.length > 0 || filters.eraFrom !== null || filters.eraTo !== null

  const {
    data: results,
    isLoading,
    isError,
    error,
  } = useQuery({
    queryKey: ["search", searchParams.toString()],
    queryFn: async () => {
      const { data, headers } = await api.get<PersonResponse[]>("/search", { params: searchParams })
      return { people: data.map(toPersonCardData), total: Number(headers["x-total-count"] ?? data.length) }
    },
    enabled: searching,
    placeholderData: keepPreviousData,
  })

  const { data: options } = useQuery({
    queryKey: ["search", "options"],
    queryFn: async () =>
      (await api.get<{ places: { name: string; count: number }[]; occupations: string[] }>("/search/options")).data,
  })

  const people = searching ? (results?.people ?? []) : []
  const totalCount = searching ? (results?.total ?? 0) : 0
  const pageCount = Math.ceil(totalCount / PAGE_SIZE)

  // Handlers
  const handleSearch = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault()
      const trimmed = inputValue.trim()
      setQuery(trimmed)
      navigate({ to: "/search", search: trimmed ? { q: trimmed } : {}, replace: true })
    },
    [inputValue, setQuery, navigate],
  )

  const handlePlaceToggle = useCallback(
    (place: string) => {
      const current = filters.places
      const updated = current.includes(place)
        ? current.filter((p) => p !== place)
        : [...current, place]
      setFilter("places", updated)
    },
    [filters.places, setFilter],
  )

  const handleOccupationToggle = useCallback(
    (occ: string) => {
      const current = filters.occupations
      const updated = current.includes(occ)
        ? current.filter((o) => o !== occ)
        : [...current, occ]
      setFilter("occupations", updated)
    },
    [filters.occupations, setFilter],
  )

  const firstShown = Math.max(0, Math.min(page - 2, pageCount - 5))
  const pageNumbers = Array.from({ length: Math.min(5, pageCount) }, (_, i) => firstShown + i)

  return (
    <div className="min-h-screen bg-sage-50 dark:bg-bg-dark">
      {/* Header */}
      <AppHeader hideSearch />

      {/* Main content with sidebar */}
      <div className="flex h-[calc(100vh-0px)] pt-16">
        {/* Filter sidebar */}
        <FilterSidebar
          availablePlaces={options?.places ?? []}
          selectedPlaces={filters.places}
          onPlaceToggle={handlePlaceToggle}
          eraFrom={filters.eraFrom}
          eraTo={filters.eraTo}
          onEraFromChange={(val) => setFilter("eraFrom", val)}
          onEraToChange={(val) => setFilter("eraTo", val)}
          availableOccupations={options?.occupations ?? []}
          selectedOccupations={filters.occupations}
          onOccupationToggle={handleOccupationToggle}
          onResetFilters={resetFilters}
          isOpen={filterSidebarOpen}
          onClose={() => setFilterSidebarOpen(false)}
        />

        {/* Main content area */}
        <main className="flex-1 overflow-y-auto">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            {/* Breadcrumbs */}
            <div className="mb-6">
              <Breadcrumbs
                items={[{ label: "Search", active: true }]}
              />
            </div>

            {/* Page title + search input */}
            <div className="mb-8">
              <h1 className="text-3xl font-bold text-earth-900 dark:text-dark-text mb-4 font-serif">
                Find Your Roots
              </h1>
              <form onSubmit={handleSearch} className="relative">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-5 w-5 text-sage-400 dark:text-dark-text-muted" />
                <input aria-label="Search by name, place, or keyword"
                  type="text"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  placeholder="Search by name, place, or keyword..."
                  className="block w-full pl-12 pr-4 py-3 border-2 border-sage-200 dark:border-dark-border rounded-lg bg-white dark:bg-dark-surface text-earth-900 dark:text-dark-text placeholder-sage-400 dark:placeholder-dark-text-muted focus:outline-none focus:border-primary transition-colors text-base"
                />
                {/* Mobile filter toggle */}
                <button aria-label="Filters"
                  type="button"
                  onClick={() => setFilterSidebarOpen(true)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-2 text-sage-400 dark:text-dark-text-muted hover:text-primary-dark dark:hover:text-primary lg:hidden"
                >
                  <SlidersHorizontal className="h-5 w-5" />
                </button>
              </form>
            </div>

            {/* Results grid */}
            <PersonCardGrid
              persons={people}
              totalCount={totalCount}
              isLoading={isLoading}
              isError={isError}
              error={error}
              query={query}
              searching={searching}
              sortBy={sortBy}
              onSortChange={setSortBy}
            />

            {/* Pagination */}
            {pageCount > 1 && (
              <div className="flex items-center justify-center gap-2 mt-8">
                <button aria-label="Previous page"
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  disabled={page === 0}
                  className="p-2 rounded-lg border border-sage-200 dark:border-dark-border text-sage-800 dark:text-dark-text hover:bg-sage-50 dark:hover:bg-dark-surface disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>

                {pageNumbers.map((pageNum) => (
                  <button
                    key={pageNum}
                    aria-label={`Page ${pageNum + 1}`}
                    aria-current={pageNum === page ? "page" : undefined}
                    onClick={() => setPage(pageNum)}
                    className={
                      pageNum === page
                        ? "w-9 h-9 rounded-lg text-sm font-medium bg-primary text-earth-900"
                        : "w-9 h-9 rounded-lg text-sm font-medium border border-sage-200 dark:border-dark-border text-earth-900 dark:text-dark-text hover:bg-sage-50 dark:hover:bg-dark-surface transition-colors"
                    }
                  >
                    {pageNum + 1}
                  </button>
                ))}

                <button aria-label="Next page"
                  onClick={() => setPage((p) => p + 1)}
                  disabled={page >= pageCount - 1}
                  className="p-2 rounded-lg border border-sage-200 dark:border-dark-border text-sage-800 dark:text-dark-text hover:bg-sage-50 dark:hover:bg-dark-surface disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  )
}
