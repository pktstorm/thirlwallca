import { request } from "@playwright/test"

/** Creates a small made-up family through the API, once per database. */
export default async function seed() {
  const api = await request.newContext({
    baseURL: "http://localhost:8000",
    extraHTTPHeaders: { Authorization: "Bearer dev" },
  })
  const post = async (path: string, data: object): Promise<string> => {
    const res = await api.post(`/api/v1${path}`, { data })
    if (!res.ok()) throw new Error(`POST ${path}: ${res.status()} ${await res.text()}`)
    return (await res.json()).id
  }

  const existing = await api.get("/api/v1/tree")
  if (!existing.ok()) throw new Error(`GET /tree: ${existing.status()} ${await existing.text()}`)
  if ((await existing.text()).includes("Testperson")) return

  const person = (first_name: string, gender: string, birth_date: string) =>
    post("/persons", { first_name, last_name: "Testperson", gender, birth_date })
  const father = await person("Arthur", "male", "1900-01-01")
  const mother = await person("Beatrice", "female", "1902-01-01")
  const child = await person("Clara", "female", "1930-01-01")
  await post("/relationships", { person_id: father, related_person_id: mother, relationship: "spouse" })
  for (const parent of [father, mother])
    await post("/relationships", { person_id: child, related_person_id: parent, relationship: "parent_child" })

  const from = await post("/locations", { name: "Hexham", latitude: 54.97, longitude: -2.1, country: "England" })
  const to = await post("/locations", { name: "Ottawa", latitude: 45.42, longitude: -75.7, country: "Canada" })
  await post("/migrations", { person_id: father, from_location_id: from, to_location_id: to, year: 1925 })

  await post("/events", { title: "Summer reunion", description: "Bring a dish.", event_date: "2030-07-01", location_text: "Hexham" })
  await post("/family-stories", { title: "From Hexham to Ottawa", content: "They sailed in the spring." })
  await post("/questions", { title: "Who is in the wedding photo?", body: "Taken about 1925." })
  await post("/research", { title: "Arthur's birth record", body: "Not in the parish register.", status: "open" })
  await post("/traditions", { title: "Christmas pudding", category: "recipe", content: "Stir on the last Sunday before Advent." })
  await post("/memories", { person_id: child, body: "Clara always had a story." })
  await post("/timeline-events", { person_id: child, title: "Started school", event_date: "1935-09-01" })
  await api.dispose()
}
