import { api } from "./api"

export interface Place {
  city: string
  region: string | null
  country: string | null
}

/** What the API expects for a place: null when every box is empty. */
export function toPlace(city: string, region: string, country: string): Place | null {
  // The API needs a name, so "Yorkshire, England" with no town becomes the name itself
  const parts = [city, region, country].map((p) => p.trim())
  const first = parts.findIndex(Boolean)
  if (first < 0) return null
  return {
    city: parts[first]!,
    region: first < 1 ? parts[1] || null : null,
    country: first < 2 ? parts[2] || null : null,
  }
}

export const samePlace = (a: Place | null, b: Place | null) => JSON.stringify(a) === JSON.stringify(b)

export async function createLocation({ city, region, country }: Place): Promise<string> {
  return (await api.post<{ id: string }>("/locations", { name: city, region, country })).data.id
}
