import { request } from "@playwright/test"
import { BIG_FAMILY } from "./helpers"

/** Creates two made-up families through the API, once per database: one small, one big with long names. */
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
  const people = await existing.text()
  if (!people.includes("Testperson")) await smallFamily(post)
  if (!people.includes(BIG_FAMILY)) await bigFamily(post)
  await api.dispose()
}

type Post = (path: string, data: object) => Promise<string>

async function smallFamily(post: Post) {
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
}

/** Everything that has been too wide for a phone: long names, long links, and a lot of relatives. */
async function bigFamily(post: Post) {
  const person = (first_name: string, gender: string, year: number, more: object = {}) =>
    post("/persons", { first_name, last_name: BIG_FAMILY, gender, birth_date: `${year}-03-02`, ...more })
  const couple = async (a: string, b: string, children: string[]) => {
    await post("/relationships", { person_id: a, related_person_id: b, relationship: "spouse" })
    for (const child of children)
      for (const parent of [a, b]) await post("/relationships", { person_id: child, related_person_id: parent, relationship: "parent_child" })
  }
  const words = "In the spring the family left the stone farmhouse and travelled to Liverpool, where they waited eleven days for passage. "
  const link = "https://www.example.com/a/very/long/link/that/someone/pasted/without/any/spaces?with=parameters"

  const centre = await person("Wilhelmina Alexandrina", "female", 1932, {
    preferred_name: "Wilhelmina", maiden_name: "Cholmondeley", occupation: "Schoolteacher, church organist and part-time postmistress",
    bio: words.repeat(4), notes: link, education: link, burial_location: "St. Bartholomew's Anglican Cemetery, Rockcliffe Park, Ottawa",
  })
  const father = await person("Bartholomew Christopher", "male", 1903)
  const mother = await person("Evangeline", "female", 1905)
  const names = ["Alexandra", "Maximilian", "Christabel", "Ferdinand", "Gwendolyn"]
  const all = (gender: string, year: number) => Promise.all(names.map((n, i) => person(n, gender, year + i * 2)))
  await couple(await person("Archibald", "male", 1872), await person("Clementina", "female", 1874), [father])
  await couple(await person("Montgomery", "male", 1873), await person("Philippa", "female", 1875), [mother])
  await couple(father, mother, [centre, ...(await all("male", 1934))])
  await couple(centre, await person("Peregrine", "male", 1930), await all("female", 1955))

  const title = "How the family of Northumberland came to settle in the Ottawa Valley"
  await post("/stories", {
    title, subtitle: "As told to her granddaughter in the summer of 2009", published: true, person_ids: [centre],
    content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `${words} ${link}` }] }] },
  })
  for (const event_date of ["1940-09-01", "1952-07-12"])
    await post("/timeline-events", { person_id: centre, title: "Started at the Royal Grammar School for Girls", description: words, event_date })
  await post("/memories", { person_id: centre, body: `${words} ${link}` })
  await post("/events", { title, description: words, event_date: "2031-07-01", location_text: "Thirlwall Castle, near Greenhead, Northumberland CA8 7HY" })
  await post("/family-stories", { title, content: `${words} ${link}`, published: true })
  await post("/questions", { title: "Does anybody recognise the gentleman standing second from the left?", body: link })
  await post("/research", { title, body: link, status: "in_progress" })
  await post("/traditions", { title: "Great-Grandmother Clementina's shortbread", category: "recipe", content: words, person_ids: [centre] })
}
