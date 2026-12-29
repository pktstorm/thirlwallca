/**
 * The family as a graph, and the questions the tree asks of it.
 *
 * Everything is derived from the nodes and edges that GET /tree already
 * returns, so moving between people never waits on the network.
 */
import type { ApiTreeEdge, ApiTreeNode } from "../components/tree/FamilyTreeCanvas"

export type Gender = "male" | "female" | "other" | "unknown"

export interface FamilyPerson {
  id: string
  firstName: string
  lastName: string
  maidenName: string | null
  fullName: string
  gender: Gender
  birthYear: number | null
  deathYear: number | null
  isLiving: boolean
  photoUrl: string | null
  occupation: string | null
}

export interface FamilyGraph {
  people: Map<string, FamilyPerson>
  parents: Map<string, string[]>
  children: Map<string, string[]>
  spouses: Map<string, string[]>
}

const yearOf = (date: string | null | undefined): number | null => {
  const year = date ? parseInt(date.split("-")[0]!, 10) : NaN
  return Number.isNaN(year) ? null : year
}

const FATHER_FIRST: Record<Gender, number> = { male: 0, female: 1, other: 2, unknown: 2 }

export function buildFamilyGraph(nodes: ApiTreeNode[], edges: ApiTreeEdge[]): FamilyGraph {
  const people = new Map<string, FamilyPerson>()
  for (const { id, data } of nodes) {
    const maiden = data.maiden_name
    people.set(id, {
      id,
      firstName: data.first_name,
      lastName: data.last_name,
      maidenName: typeof maiden === "string" && maiden !== data.last_name ? maiden : null,
      fullName: [data.first_name, data.middle_name, data.last_name].filter(Boolean).join(" "),
      gender: data.gender ?? "unknown",
      birthYear: yearOf(data.birth_date),
      deathYear: yearOf(data.death_date),
      isLiving: data.is_living,
      photoUrl: data.profile_photo_url,
      occupation: data.occupation,
    })
  }

  const parents = new Map<string, string[]>()
  const children = new Map<string, string[]>()
  const spouses = new Map<string, string[]>()
  const link = (map: Map<string, string[]>, from: string, to: string) => {
    const list = map.get(from)
    if (!list) map.set(from, [to])
    else if (!list.includes(to)) list.push(to)
  }

  for (const edge of edges) {
    if (!people.has(edge.source) || !people.has(edge.target)) continue
    if (edge.type === "parent_child") {
      link(parents, edge.target, edge.source)
      link(children, edge.source, edge.target)
    } else {
      link(spouses, edge.source, edge.target)
      link(spouses, edge.target, edge.source)
    }
  }

  const byBirth = (a: string, b: string) =>
    (people.get(a)!.birthYear ?? Infinity) - (people.get(b)!.birthYear ?? Infinity) || 0
  for (const list of children.values()) list.sort(byBirth)
  for (const list of spouses.values()) list.sort(byBirth)
  for (const list of parents.values()) {
    list.sort((a, b) => FATHER_FIRST[people.get(a)!.gender] - FATHER_FIRST[people.get(b)!.gender])
  }

  return { people, parents, children, spouses }
}

export const parentsOf = (g: FamilyGraph, id: string) => g.parents.get(id) ?? []
export const childrenOf = (g: FamilyGraph, id: string) => g.children.get(id) ?? []
export const spousesOf = (g: FamilyGraph, id: string) => g.spouses.get(id) ?? []

export function formatYears(p: FamilyPerson): string {
  if (p.isLiving) return p.birthYear ? `Born ${p.birthYear}` : "Living"
  if (!p.birthYear && !p.deathYear) return "Dates unknown"
  return `${p.birthYear ?? "?"} – ${p.deathYear ?? "?"}`
}

export function siblingsOf(g: FamilyGraph, id: string): string[] {
  const siblings = new Set(parentsOf(g, id).flatMap((parent) => childrenOf(g, parent)))
  siblings.delete(id)
  return [...siblings].sort(
    (a, b) => (g.people.get(a)!.birthYear ?? 9999) - (g.people.get(b)!.birthYear ?? 9999),
  )
}

/** Both have two known parents but share only one of them. */
function isHalfSibling(g: FamilyGraph, a: string, b: string): boolean {
  const pa = parentsOf(g, a)
  const pb = parentsOf(g, b)
  return pa.length >= 2 && pb.length >= 2 && pa.filter((p) => pb.includes(p)).length === 1
}

/** Children grouped by their other parent, so second marriages stay readable. */
export function childGroups(g: FamilyGraph, id: string): { partnerId: string | null; childIds: string[] }[] {
  const groups = new Map<string | null, string[]>()
  for (const child of childrenOf(g, id)) {
    const other = parentsOf(g, child).find((p) => p !== id) ?? null
    groups.set(other, [...(groups.get(other) ?? []), child])
  }
  return [...groups].map(([partnerId, childIds]) => ({ partnerId, childIds }))
}

// ---------------------------------------------------------------------------
// Generations
// ---------------------------------------------------------------------------

/** Generation of everyone reachable from `rootId`: 0 is theirs, positive is older. */
export function generationsFrom(g: FamilyGraph, rootId: string): Map<string, number> {
  const levels = new Map<string, number>([[rootId, 0]])
  const queue = [rootId]
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]!
    const level = levels.get(id)!
    const visit = (ids: string[], next: number) => {
      for (const n of ids) {
        if (levels.has(n)) continue
        levels.set(n, next)
        queue.push(n)
      }
    }
    visit(parentsOf(g, id), level + 1)
    visit(childrenOf(g, id), level - 1)
    visit(spousesOf(g, id), level)
  }
  return levels
}

export function generationName(level: number): string {
  if (level === 0) return "Your generation"
  if (level === 1) return "Your parents' generation"
  if (level === 2) return "Your grandparents' generation"
  if (level === 3) return "Your great-grandparents' generation"
  if (level > 3) return `Your ${ordinal(level - 2)} great-grandparents' generation`
  if (level === -1) return "Your children's generation"
  if (level === -2) return "Your grandchildren's generation"
  return `${-level} generations after you`
}

/**
 * The longest known line of parents above someone, starting with them.
 * Ties go to the parent listed first.
 */
export function longestAncestorLine(g: FamilyGraph, id: string): string[] {
  const memo = new Map<string, string[]>()
  const walk = (current: string, onPath: Set<string>): string[] => {
    const known = memo.get(current)
    if (known) return known
    let best: string[] = []
    for (const parent of parentsOf(g, current)) {
      if (onPath.has(parent)) continue // bad data: someone listed as their own ancestor
      const line = walk(parent, new Set(onPath).add(parent))
      if (line.length > best.length) best = line
    }
    const result = [current, ...best]
    memo.set(current, result)
    return result
  }
  return walk(id, new Set([id]))
}

// ---------------------------------------------------------------------------
// Relationships
// ---------------------------------------------------------------------------

export function ordinal(n: number): string {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return `${n}th`
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`
}

type Words = [male: string, female: string, neutral: string]
const pick = (gender: Gender, [male, female, neutral]: Words) =>
  gender === "male" ? male : gender === "female" ? female : neutral

const SPOUSE: Words = ["husband", "wife", "spouse"]
const PARENT: Words = ["father", "mother", "parent"]
const CHILD: Words = ["son", "daughter", "child"]
const SIBLING: Words = ["brother", "sister", "sibling"]
const PIBLING: Words = ["uncle", "aunt", "aunt or uncle"]
const NIBLING: Words = ["nephew", "niece", "niece or nephew"]

const greats = (n: number) => (n <= 0 ? "" : n === 1 ? "great-" : `${ordinal(n)} great-`)

/** Name for a blood relative `up` steps above you and then `down` steps back down. */
export function kinName(up: number, down: number, gender: Gender): string {
  if (down === 0) return up === 1 ? pick(gender, PARENT) : `${greats(up - 2)}grand${pick(gender, PARENT)}`
  if (up === 0) return down === 1 ? pick(gender, CHILD) : `${greats(down - 2)}grand${pick(gender, CHILD)}`
  if (up === 1 && down === 1) return pick(gender, SIBLING)
  if (down === 1) return `${greats(up - 2)}${pick(gender, PIBLING)}`
  if (up === 1) return `${greats(down - 2)}${pick(gender, NIBLING)}`
  const removed = Math.abs(up - down)
  const suffix = removed === 0 ? "" : removed === 1 ? " once removed" : removed === 2 ? " twice removed" : ` ${removed} times removed`
  return `${ordinal(Math.min(up, down) - 1)} cousin${suffix}`
}

/** Steps up from someone to each of their ancestors (themselves included at 0). */
function ancestorSteps(g: FamilyGraph, id: string): Map<string, number> {
  const steps = new Map([[id, 0]])
  const queue = [id]
  for (let i = 0; i < queue.length; i++) {
    for (const parent of parentsOf(g, queue[i]!)) {
      if (steps.has(parent)) continue
      steps.set(parent, steps.get(queue[i]!)! + 1)
      queue.push(parent)
    }
  }
  return steps
}

interface Kin {
  up: number
  down: number
}

/** Answers "how is this person related to me?" for one fixed "me". */
export function createRelationshipFinder(g: FamilyGraph, meId: string) {
  const mine = ancestorSteps(g, meId)
  const inLaws = spousesOf(g, meId).map((id) => ({ id, steps: ancestorSteps(g, id) }))

  const kin = (from: Map<string, number>, targetId: string): Kin | null => {
    let best: Kin | null = null
    for (const [ancestor, down] of ancestorSteps(g, targetId)) {
      const up = from.get(ancestor)
      if (up !== undefined && (!best || up + down < best.up + best.down)) best = { up, down }
    }
    return best
  }

  const describe = (targetId: string): string | null => {
    const target = g.people.get(targetId)
    if (!target) return null
    if (targetId === meId) return "This is you"

    const blood = kin(mine, targetId)
    if (blood) {
      const half = blood.up === 1 && blood.down === 1 && isHalfSibling(g, meId, targetId)
      return `Your ${half ? "half-" : ""}${kinName(blood.up, blood.down, target.gender)}`
    }
    if (inLaws.some((s) => s.id === targetId)) return `Your ${pick(target.gender, SPOUSE)}`

    // Married to one of my relatives. The closest one gives the clearest name.
    const via = spousesOf(g, targetId)
      .map((id) => ({ person: g.people.get(id)!, kin: kin(mine, id) }))
      .filter((v): v is { person: FamilyPerson; kin: Kin } => v.kin !== null)
      .sort((a, b) => a.kin.up + a.kin.down - b.kin.up - b.kin.down)[0]
    if (via) {
      const { up, down } = via.kin
      if (up === 0 && down === 1) return `Your ${pick(target.gender, CHILD)}-in-law`
      if (up === 1 && down === 0) return `Your step${pick(target.gender, PARENT)}`
      if (up === 1 && down === 1) return `Your ${pick(target.gender, SIBLING)}-in-law`
      if (down === 1) return `Your ${kinName(up, down, target.gender)} by marriage`
      const role = pick(target.gender, SPOUSE)
      return `${role[0]!.toUpperCase()}${role.slice(1)} of your ${kinName(up, down, via.person.gender)}`
    }

    // My spouse's relatives.
    for (const spouse of inLaws) {
      const theirs = kin(spouse.steps, targetId)
      if (!theirs) continue
      const { up, down } = theirs
      if (up === 1 && down === 0) return `Your ${pick(target.gender, PARENT)}-in-law`
      if (up === 1 && down === 1) return `Your ${pick(target.gender, SIBLING)}-in-law`
      if (up === 0 && down === 1) return `Your step${pick(target.gender, CHILD)}`
      const role = pick(g.people.get(spouse.id)!.gender, SPOUSE)
      return `Your ${role}'s ${kinName(up, down, target.gender)}`
    }
    return null
  }

  return describe
}

/** Shortest chain of people linking two relatives, both ends included. */
export function connectionPath(g: FamilyGraph, fromId: string, toId: string): string[] | null {
  const cameFrom = new Map<string, string | null>([[fromId, null]])
  const queue = [fromId]
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]!
    if (id === toId) {
      const path: string[] = []
      for (let at: string | null = id; at !== null; at = cameFrom.get(at) ?? null) path.unshift(at)
      return path
    }
    for (const next of [...parentsOf(g, id), ...childrenOf(g, id), ...spousesOf(g, id)]) {
      if (cameFrom.has(next)) continue
      cameFrom.set(next, id)
      queue.push(next)
    }
  }
  return null
}

// ---------------------------------------------------------------------------
// Life story
// ---------------------------------------------------------------------------

export interface LifeEvent {
  year: number
  text: string
  personId?: string
}

/** What the tree alone can tell us about someone's life. */
export function familyEventsInLife(g: FamilyGraph, id: string): LifeEvent[] {
  const person = g.people.get(id)
  if (!person?.birthYear) return []
  const born = person.birthYear
  const end = person.deathYear ?? (person.isLiving ? Infinity : born + 100)
  const during = (year: number | null): year is number => year !== null && year >= born && year <= end

  const events: LifeEvent[] = []
  for (const sibling of siblingsOf(g, id)) {
    const s = g.people.get(sibling)!
    if (during(s.birthYear)) {
      events.push({ year: s.birthYear, text: `Their ${pick(s.gender, SIBLING)} ${s.firstName} was born`, personId: sibling })
    }
  }
  for (const child of childrenOf(g, id)) {
    const c = g.people.get(child)!
    if (during(c.birthYear)) {
      events.push({ year: c.birthYear, text: `Their ${pick(c.gender, CHILD)} ${c.firstName} was born`, personId: child })
    }
    if (during(c.deathYear)) {
      events.push({ year: c.deathYear, text: `Their ${pick(c.gender, CHILD)} ${c.firstName} died`, personId: child })
    }
  }
  const losses: [string[], Words][] = [
    [parentsOf(g, id), PARENT],
    [spousesOf(g, id), SPOUSE],
  ]
  for (const [ids, words] of losses) {
    for (const other of ids) {
      const o = g.people.get(other)!
      if (during(o.deathYear)) {
        events.push({ year: o.deathYear, text: `Their ${pick(o.gender, words)} ${o.firstName} died`, personId: other })
      }
    }
  }
  return events.sort((a, b) => a.year - b.year)
}

// ---------------------------------------------------------------------------
// Finding people
// ---------------------------------------------------------------------------

const normalise = (text: string) =>
  text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")

/** Every typed word must start one of their names, or be their birth or death year. */
export function searchPeople(g: FamilyGraph, query: string, limit = 8): FamilyPerson[] {
  const words = normalise(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return []
  const scored: { person: FamilyPerson; score: number }[] = []
  for (const person of g.people.values()) {
    const names = normalise(`${person.fullName} ${person.maidenName ?? ""}`).split(/[\s-]+/)
    const years = [String(person.birthYear), String(person.deathYear)]
    if (!words.every((w) => names.some((n) => n.startsWith(w)) || years.includes(w))) continue
    const exactFirst = normalise(person.firstName).startsWith(words[0]!) ? 0 : 1
    scored.push({ person, score: exactFirst })
  }
  return scored
    .sort((a, b) => a.score - b.score || (b.person.birthYear ?? 0) - (a.person.birthYear ?? 0))
    .slice(0, limit)
    .map((s) => s.person)
}
