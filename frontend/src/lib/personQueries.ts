import { queryOptions } from "@tanstack/react-query"
import { api } from "./api"
import type { TimelineEventApiResponse } from "@/components/story/TimelineSection"
import type { LocationSummary, Person } from "@/types/person"
import type { Story } from "@/types/story"

/**
 * Everything pages load about one person. Two pages that use the same key must
 * store the same thing under it, so the key and the loader live here together.
 */

export interface PersonApiResponse {
  id: string
  first_name: string
  preferred_name: string | null
  middle_name: string | null
  last_name: string
  maiden_name: string | null
  suffix: string | null
  gender: "male" | "female" | "other" | "unknown"
  birth_date: string | null
  birth_date_approx: boolean
  death_date: string | null
  death_date_approx: boolean
  is_living: boolean
  bio: string | null
  occupation: string | null
  profile_photo_url: string | null
  nicknames: string | null
  birth_place_text: string | null
  death_place_text: string | null
  birth_location: LocationSummary | null
  death_location: LocationSummary | null
  cause_of_death: string | null
  ethnicity: string | null
  religion: string | null
  education: string | null
  military_service: string | null
  burial_location: string | null
  notes: string | null
  birth_notes: string | null
  created_at: string
  updated_at: string
}

export function mapApiPerson(data: PersonApiResponse): Person {
  return {
    id: data.id,
    firstName: data.first_name,
    preferredName: data.preferred_name ?? null,
    middleName: data.middle_name,
    lastName: data.last_name,
    maidenName: data.maiden_name,
    suffix: data.suffix,
    gender: data.gender,
    birthDate: data.birth_date,
    birthDateApprox: data.birth_date_approx,
    deathDate: data.death_date,
    deathDateApprox: data.death_date_approx,
    isLiving: data.is_living,
    bio: data.bio,
    occupation: data.occupation,
    profilePhotoUrl: data.profile_photo_url,
    birthLocationId: null,
    deathLocationId: null,
    nicknames: data.nicknames ?? null,
    birthPlaceText: data.birth_place_text ?? null,
    deathPlaceText: data.death_place_text ?? null,
    birthLocation: data.birth_location ?? null,
    deathLocation: data.death_location ?? null,
    causeOfDeath: data.cause_of_death ?? null,
    ethnicity: data.ethnicity ?? null,
    religion: data.religion ?? null,
    education: data.education ?? null,
    militaryService: data.military_service ?? null,
    burialLocation: data.burial_location ?? null,
    notes: data.notes ?? null,
    birthNotes: data.birth_notes ?? null,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  }
}

export interface StoryApiResponse {
  id: string
  title: string
  subtitle: string | null
  content: unknown
  cover_image_url: string | null
  author_id: string
  published: boolean
  created_at: string
  updated_at: string
}

export function mapApiStory(data: StoryApiResponse): Story {
  return {
    id: data.id,
    title: data.title,
    subtitle: data.subtitle,
    content: data.content,
    coverImageUrl: data.cover_image_url,
    authorId: data.author_id,
    published: data.published,
    createdAt: data.created_at,
    updatedAt: data.updated_at,
  }
}

export const personQuery = (personId: string) =>
  queryOptions({
    queryKey: ["person", personId],
    queryFn: async () => mapApiPerson((await api.get<PersonApiResponse>(`/persons/${personId}`)).data),
  })

export interface PersonMediaItem {
  id: string
  s3_key: string
  title: string | null
  media_type: string
}

export const personMediaQuery = (personId: string) =>
  queryOptions({
    queryKey: ["person-media", personId],
    queryFn: async () =>
      (await api.get<PersonMediaItem[]>("/media", { params: { person_id: personId, limit: 1000 } })).data,
  })

/** The story to show on their page: the newest published one. */
export const publishedStoryQuery = (personId: string) =>
  queryOptions({
    queryKey: ["stories", personId, "published"],
    queryFn: async () => {
      const { data } = await api.get<StoryApiResponse[]>("/stories", { params: { person_id: personId, published: true } })
      return data[0] ? mapApiStory(data[0]) : null
    },
  })

export const timelineEventsQuery = (personId: string) =>
  queryOptions({
    queryKey: ["timeline-events", personId],
    queryFn: async () =>
      (await api.get<TimelineEventApiResponse[]>("/timeline-events", { params: { person_id: personId } })).data,
  })
