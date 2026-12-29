import { describe, expect, it } from "vitest"
import {
  buildFamilyGraph, childGroups, connectionPath, createRelationshipFinder, familyEventsInLife,
  generationsFrom, longestAncestorLine, searchPeople, siblingsOf,
} from "./family"
import type { ApiTreeEdge, ApiTreeNode } from "../components/tree/FamilyTreeCanvas"

const person = (id: string, gender: "male" | "female" | "unknown", born?: number, died?: number): ApiTreeNode => ({
  id,
  label: id,
  data: {
    id, first_name: id, last_name: "Thirlwall", gender,
    birth_date: born ? `${born}-01-01` : null, death_date: died ? `${died}-01-01` : null,
    is_living: !died, profile_photo_url: null, occupation: null,
  },
})
const child = (parent: string, kid: string): ApiTreeEdge => ({ id: `${parent}>${kid}`, source: parent, target: kid, type: "parent_child" })
const wed = (a: string, b: string): ApiTreeEdge => ({ id: `${a}=${b}`, source: a, target: b, type: "spouse" })

const g = buildFamilyGraph(
  [
    person("GGpa", "male", 1850, 1920), person("Gpa", "male", 1880, 1950), person("Gma", "female", 1882, 1960),
    person("GreatUncle", "male", 1884, 1950), person("SecondUp", "female", 1912, 1990),
    person("Dad", "male", 1910, 1980), person("Mum", "female", 1912, 1999), person("StepMum", "female", 1920, 2000),
    person("Uncle", "male", 1914, 1990), person("UncleWife", "female", 1915, 1995), person("Cousin", "female", 1945),
    person("CousinHusband", "male", 1944), person("CousinKid", "unknown", 1970), person("SecondCousin", "male", 1940),
    person("Me", "female", 1942), person("Sis", "female", 1944), person("Half", "male", 1952),
    person("SisHusband", "male", 1943), person("Hub", "male", 1940), person("HubDad", "male", 1910, 1970),
    person("HubGma", "female", 1885, 1960), person("StepSon", "male", 1962), person("Kid", "male", 1966),
    person("KidWife", "female", 1967), person("GrandKid", "female", 1995), person("Stranger", "male", 1900, 1950),
  ],
  [
    child("GGpa", "Gpa"), child("GGpa", "GreatUncle"), child("GreatUncle", "SecondUp"), child("SecondUp", "SecondCousin"),
    wed("Gpa", "Gma"), child("Gma", "Dad"), child("Gpa", "Dad"), child("Gpa", "Uncle"), child("Gma", "Uncle"),
    wed("Dad", "Mum"), wed("Dad", "StepMum"), wed("Uncle", "UncleWife"), child("Uncle", "Cousin"), child("UncleWife", "Cousin"),
    wed("Cousin", "CousinHusband"), child("Cousin", "CousinKid"),
    child("Dad", "Me"), child("Mum", "Me"), child("Dad", "Sis"), child("Mum", "Sis"), child("Dad", "Half"), child("StepMum", "Half"),
    wed("Sis", "SisHusband"), wed("Me", "Hub"), child("HubDad", "Hub"), child("HubGma", "HubDad"), child("Hub", "StepSon"),
    child("Me", "Kid"), child("Hub", "Kid"), wed("Kid", "KidWife"), child("Kid", "GrandKid"),
  ],
)

describe("relationships from Me", () => {
  const describeFor = createRelationshipFinder(g, "Me")
  it.each([
    ["Me", "This is you"],
    ["Dad", "Your father"], ["Gma", "Your grandmother"], ["GGpa", "Your great-grandfather"],
    ["Sis", "Your sister"], ["Half", "Your half-brother"],
    ["Uncle", "Your uncle"], ["GreatUncle", "Your great-uncle"], ["UncleWife", "Your aunt by marriage"],
    ["Cousin", "Your 1st cousin"], ["CousinKid", "Your 1st cousin once removed"], ["SecondCousin", "Your 2nd cousin"],
    ["CousinHusband", "Husband of your 1st cousin"],
    ["StepMum", "Your stepmother"], ["SisHusband", "Your brother-in-law"],
    ["Hub", "Your husband"], ["HubDad", "Your father-in-law"], ["HubGma", "Your husband's grandmother"], ["StepSon", "Your stepson"],
    ["Kid", "Your son"], ["KidWife", "Your daughter-in-law"], ["GrandKid", "Your granddaughter"],
    ["Stranger", null],
  ])("%s → %s", (id, expected) => {
    expect(describeFor(id)).toBe(expected)
  })
})

describe("family structure", () => {
  it("lists parents father first whatever order the edges came in", () => {
    expect(g.parents.get("Dad")).toEqual(["Gpa", "Gma"])
  })
  it("includes half-siblings, oldest first", () => {
    expect(siblingsOf(g, "Me")).toEqual(["Sis", "Half"])
  })
  it("groups children by their other parent", () => {
    expect(childGroups(g, "Dad")).toEqual([
      { partnerId: "Mum", childIds: ["Me", "Sis"] },
      { partnerId: "StepMum", childIds: ["Half"] },
    ])
  })
  it("numbers generations upwards and leaves out unconnected people", () => {
    const levels = generationsFrom(g, "Me")
    expect([levels.get("GGpa"), levels.get("Hub"), levels.get("GrandKid"), levels.has("Stranger")]).toEqual([3, 0, -2, false])
  })
  it("finds the longest line back", () => {
    expect(longestAncestorLine(g, "Kid")).toEqual(["Kid", "Me", "Dad", "Gpa", "GGpa"])
  })
  it("survives someone recorded as their own ancestor", () => {
    const loop = buildFamilyGraph([person("A", "male"), person("B", "male")], [child("A", "B"), child("B", "A")])
    expect(longestAncestorLine(loop, "A")).toEqual(["A", "B"])
    expect(createRelationshipFinder(loop, "A")("B")).toBe("Your father")
  })
  it("ignores edges to people who are not in the tree", () => {
    const partial = buildFamilyGraph([person("A", "male")], [child("ghost", "A")])
    expect(partial.parents.get("A")).toBeUndefined()
  })
  it("connects two people through everyone in between", () => {
    expect(connectionPath(g, "Me", "Cousin")).toEqual(["Me", "Dad", "Gpa", "Uncle", "Cousin"])
    expect(connectionPath(g, "Me", "Stranger")).toBeNull()
  })
})

it("tells a life from births and deaths that fell inside it", () => {
  expect(familyEventsInLife(g, "Gpa").map((e) => `${e.year} ${e.text}`)).toEqual([
    "1884 Their brother GreatUncle was born", "1910 Their son Dad was born",
    "1914 Their son Uncle was born", "1920 Their father GGpa died",
  ])
})

describe("search", () => {
  it("matches word starts and years, in any order", () => {
    expect(searchPeople(g, "thirl gp").map((p) => p.id)).toEqual(["Gpa"])
    expect(searchPeople(g, "1970 cousin").map((p) => p.id)).toEqual(["CousinKid"])
  })
  it("returns nothing for blank input", () => {
    expect(searchPeople(g, "  ")).toEqual([])
  })
})
