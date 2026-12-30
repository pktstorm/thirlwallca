import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { daysFromNow, formatDay, lifeYears, timeAgo, yearOf } from "./dates"

describe("family dates", () => {
  const zone = process.env.TZ
  beforeEach(() => {
    process.env.TZ = "America/Toronto"
    vi.useFakeTimers({ now: new Date("2026-06-10T01:30:00Z") }) // still the 9th in Toronto
  })
  afterEach(() => {
    vi.useRealTimers()
    process.env.TZ = zone
  })

  it("keeps the day it was given, west of London too", () => {
    expect(formatDay("1946-01-01")).toBe("January 1, 1946")
    expect(yearOf("1946-01-01")).toBe(1946)
    expect(lifeYears("1946-01-01", null, true)).toBe("b. 1946")
  })
  it("shows only the year when that's all anyone knows", () => {
    expect(formatDay("1880-01-01", true)).toBe("c. 1880")
    expect(formatDay("1880-05-02", true)).toBe("c. May 2, 1880")
    expect(formatDay(null)).toBe("")
  })
  it("counts days by the calendar, not by hours", () => {
    expect(daysFromNow("2026-06-09")).toBe("Today")
    expect(daysFromNow("2026-06-10")).toBe("Tomorrow")
    expect(daysFromNow("2026-06-06")).toBe("3 days ago")
  })
  it("says how long ago something was written", () => {
    expect(timeAgo("2026-06-10T01:29:40Z")).toBe("Just now")
    expect(timeAgo("2026-06-09T22:30:00Z")).toBe("3 hours ago")
    expect(timeAgo("2026-01-02T15:00:00Z")).toBe("Jan 2, 2026")
  })
})
