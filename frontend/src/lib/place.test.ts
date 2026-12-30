import { describe, expect, it } from "vitest"
import { samePlace, toPlace } from "./place"

describe("toPlace", () => {
  it("is null when nothing was entered, which clears the place", () => {
    expect(toPlace("", " ", "")).toBeNull()
  })
  it("keeps a region or country that has no town", () => {
    expect(toPlace("", "Yorkshire", "England")).toEqual({ city: "Yorkshire", region: null, country: "England" })
    expect(toPlace("", "", "Canada")).toEqual({ city: "Canada", region: null, country: null })
  })
  it("notices whether anything changed", () => {
    expect(samePlace(toPlace("Hexham", "", ""), toPlace(" Hexham ", "", ""))).toBe(true)
    expect(samePlace(toPlace("Hexham", "", ""), null)).toBe(false)
  })
})
