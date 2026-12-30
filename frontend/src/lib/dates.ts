import { differenceInCalendarDays, format, formatDistanceToNowStrict, parseISO } from "date-fns"

/**
 * Family dates are days without a time, like "1946-03-01". parseISO reads them
 * as that day here; new Date() reads them as midnight in London, which is the
 * day before in Canada.
 */

/** "March 1, 1946", or "c. 1946" when only the year is known. Empty without a date. */
export function formatDay(date: string | null | undefined, approx = false, pattern = "MMMM d, yyyy"): string {
  if (!date) return ""
  // Dates typed as just a year are saved as 1 January and marked approximate
  if (approx && date.endsWith("-01-01")) return `c. ${yearOf(date)}`
  return `${approx ? "c. " : ""}${format(parseISO(date), pattern)}`
}

export function yearOf(date: string | null | undefined): number | null {
  return date ? Number(date.slice(0, 4)) : null
}

/** "b. 1946", "1880–1951" */
export function lifeYears(birth: string | null, death: string | null, isLiving: boolean): string {
  const born = yearOf(birth) ?? "?"
  return isLiving ? `b. ${born}` : `${born}–${yearOf(death) ?? "?"}`
}

/** "5 minutes ago", then the date once it's over a month old. */
export function timeAgo(moment: string): string {
  const then = parseISO(moment)
  const age = Date.now() - then.getTime()
  if (age < 60_000) return "Just now"
  if (age < 30 * 86_400_000) return formatDistanceToNowStrict(then, { addSuffix: true })
  return format(then, "MMM d, yyyy")
}

/** "Today", "Tomorrow", "In 12 days", "3 days ago" */
export function daysFromNow(date: string): string {
  const days = differenceInCalendarDays(parseISO(date), new Date())
  if (days === 0) return "Today"
  if (days === 1) return "Tomorrow"
  if (days === -1) return "Yesterday"
  return days > 0 ? `In ${days} days` : `${-days} days ago`
}
