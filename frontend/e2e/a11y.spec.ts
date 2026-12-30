import AxeBuilder from "@axe-core/playwright"
import type { Page } from "@playwright/test"
import { expect, familyId, signIn, test } from "./helpers"

const PAGES = [
  "/home", "/tree", "/tree/everyone", "/tree/:id", "/chart", "/map", "/search", "/search?q=Testperson",
  "/person/:id", "/person/:id/story", "/person/:id/story-edit",
  "/related", "/stats", "/calendar", "/questions", "/research", "/traditions", "/media",
  "/events", "/events/new", "/family-stories", "/family-stories/new", "/settings", "/admin",
]

/** What someone using a screen reader, or with poor eyesight, would struggle with. */
async function unreadable(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    // The chart and map zoom
    .exclude(".react-flow__viewport")
    .exclude(".maplibregl-canvas-container")
    .analyze()
  return violations.flatMap((v) =>
    v.nodes.map((n) => `${v.id}: ${n.target.join(" ")} ${n.any[0]?.message ?? n.html.slice(0, 120)}`),
  )
}

/** Things that run off the side, other than inside something that scrolls sideways. */
const cutOff = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("button, a, input, select, textarea, h1, h2, p")]
      .filter((e) => {
        const box = e.getBoundingClientRect()
        if (!box.width || !box.height || (box.right <= innerWidth + 1 && box.left >= -1)) return false
        if (e.closest(".react-flow, .maplibregl-map, [aria-hidden=true], [inert]")) return false
        for (let p = e.parentElement; p && p !== document.body; p = p.parentElement)
          if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth) return false
        return getComputedStyle(e).visibility !== "hidden"
      })
      .map((e) => `${e.tagName} ${(e.textContent || e.getAttribute("aria-label") || "").slice(0, 40)}`),
  )

for (const path of PAGES) {
  test(`${path} is readable, and fits a phone`, async ({ page, request }) => {
    await signIn(page)
    await page.goto(path.replace(":id", await familyId(request)))
    await page.waitForLoadState("networkidle")
    expect.soft(await unreadable(page), "on a computer").toEqual([])

    await page.setViewportSize({ width: 360, height: 740 })
    await page.evaluate(() => document.documentElement.classList.add("dark"))
    // Colours fade between light and dark
    await page.waitForTimeout(400)
    expect.soft(await unreadable(page), "on a phone, in the dark").toEqual([])
    expect.soft(await cutOff(page), "cut off on a phone").toEqual([])
  })
}

for (const [name, open] of [
  ["Edit profile", (page: Page) => page.getByRole("button", { name: "Edit Profile" }).click()],
  ["Delete", (page: Page) => page.getByRole("button", { name: "Delete", exact: true }).click()],
  ["Life path", (page: Page) => page.getByRole("button", { name: "Life Path" }).click()],
] as const) {
  test(`the ${name} window is readable, and closes with Escape`, async ({ page, request }) => {
    await signIn(page)
    await page.goto(`/person/${await familyId(request)}`)
    await open(page)
    const dialog = page.getByRole(name === "Delete" ? "alertdialog" : "dialog")
    await expect(dialog).toBeVisible()
    await page.waitForTimeout(600) // it slides in
    expect(await unreadable(page)).toEqual([])
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
  })
}
