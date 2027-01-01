import type { Locator, Page } from "@playwright/test"
import { BIG_FAMILY, expect, familyId, signIn, test } from "./helpers"

// A real phone, not just a narrow window: it has a touch screen, and its own idea of how wide a page is
test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 })
const SIDEWAYS = { width: 740, height: 360 }

const PAGES = [
  "/home", "/tree/everyone", "/tree/:id", "/chart", "/map", "/search", `/search?q=${BIG_FAMILY}`,
  "/person/:id", "/person/:id/story", "/person/:id/story-edit",
  "/related", "/stats", "/calendar", "/questions", "/research", "/traditions", "/media",
  "/events", "/events/new", "/family-stories", "/family-stories/new", "/settings", "/admin", "/nowhere",
]
const SIGNED_OUT = ["/login", "/request-access", "/setup-link", "/onboard"]

/** Everything in `within` that someone holding a phone couldn't read or tap. */
const phoneProblems = (within: Locator) =>
  within.evaluate((root) => {
    const found = new Set<string>()
    const name = (e: Element) =>
      `${e.tagName.toLowerCase()} "${(e.getAttribute("aria-label") || e.textContent || e.getAttribute("placeholder") || "").trim().slice(0, 40)}"`

    const page = document.documentElement
    if (Math.max(page.scrollWidth, document.body.scrollWidth) > screen.width)
      found.add(`the page is ${page.scrollWidth}px wide on a ${screen.width}px screen`)

    const shown = [...root.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, summary, h1, h2, h3, p")].filter((e) => {
      const box = e.getBoundingClientRect()
      return (
        box.width > 1 && box.height > 1 && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
        // The chart and map zoom. Toasts go away by themselves
        !e.closest(".react-flow__viewport, .react-flow__panel, .maplibregl-map, [data-sonner-toast], .sr-only, [inert]")
      )
    })

    for (const e of shown) {
      const scrolls = (() => {
        for (let p = e.parentElement; p && p !== document.body; p = p.parentElement)
          if (/auto|scroll/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1) return true
      })()
      const box = e.getBoundingClientRect()
      if (!scrolls && (box.right > screen.width + 1 || box.left < -1)) found.add(`${name(e)} runs off the side`)
      if (!e.matches("button, a, input, select, textarea, summary")) continue

      const style = getComputedStyle(e)
      if (e.matches("input:not([type=checkbox], [type=radio], [type=file], [type=range]), select, textarea") && parseFloat(style.fontSize) < 16)
        found.add(`${name(e)} makes an iPhone zoom in (${style.fontSize})`)

      // Sliders are tapped on their handles, and links in a sentence are as tall as the sentence
      if (e.matches("[type=range]") || (e.matches("a") && style.display === "inline")) continue
      const target = e.matches("[type=checkbox], [type=radio], [type=file]") ? (e.closest("label") ?? e) : e
      const size = target.getBoundingClientRect()
      if (size.width < 39.5 || size.height < 39.5) found.add(`${name(e)} is only ${Math.round(size.width)}×${Math.round(size.height)}px`)

      // Scroll to it, as someone would, and see what a finger lands on
      target.scrollIntoView({ block: "center", inline: "center" })
      const at = target.getBoundingClientRect()
      const hit = document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2)
      if (!hit || !(target.contains(hit) || hit.contains(target))) found.add(`${name(e)} is behind ${hit ? name(hit) : "the edge of the screen"}`)
    }
    window.scrollTo(0, 0)
    return [...found]
  })

/** Signed in as the person in the middle of the big family, with photos. */
async function start(page: Page, id: string) {
  await signIn(page)
  await page.route("**/api/v1/auth/me", async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), linked_person_id: id } })
  })
  await page.route("**/api/v1/media?**", (route) =>
    route.fulfill({
      json: ["photo", "photo", "document", "audio", "video"].map((media_type, i) => ({
        id: `00000000-0000-0000-0000-00000000000${i}`, title: i ? "At the lake house, Lac-Beauchamp, summer holidays" : "IMG_20190704_154233_HDR_edited_final.jpeg",
        description: null, media_type, s3_key: `media/x/${i}.${{ photo: "svg", document: "pdf", audio: "mp3", video: "mp4" }[media_type]}`,
        s3_bucket: "b", thumbnail_s3_key: null, file_size_bytes: 1, mime_type: null, width: null, height: null, duration_seconds: null,
        date_taken: "1946-01-01", date_taken_approx: false, location_id: null, uploaded_by: "x", status: "approved",
        created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
      })),
    }),
  )
  await page.route("**/api/v1/media/*/tags", (route) => route.fulfill({ json: [{ person_id: id, person_name: `Wilhelmina ${BIG_FAMILY}` }] }))
  // Someone who moved a lot
  await page.route("**/api/v1/map/ancestor-trail/*", (route) =>
    route.fulfill({
      json: {
        places: ["Hexham", "Liverpool", "Ottawa", "Peterborough", "Vancouver", "Niagara-on-the-Lake"].map((city, i) => ({
          person_id: id, person_name: "Wilhelmina", place_type: i === 0 ? "birth" : i === 5 ? "death" : "residence", location_id: `${i}`,
          latitude: 45 + i, longitude: -75 + i, city, region: null, country: null, year: 1930 + i * 10, generation: 0,
        })),
      },
    }),
  )
  await page.route("**/media/media/x/*", (route) =>
    route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="100%" height="100%" fill="#7a9"/></svg>' }),
  )
}

async function checkBothWays(page: Page, within: Locator) {
  const upright = page.viewportSize()!
  expect.soft(await phoneProblems(within), "upright").toEqual([])
  await page.setViewportSize(SIDEWAYS)
  await page.waitForTimeout(300)
  expect.soft(await phoneProblems(within), "on its side").toEqual([])
  await page.setViewportSize(upright)
}

for (const path of [...PAGES, ...SIGNED_OUT]) {
  test(`${path} works on a phone`, async ({ page, request }) => {
    const id = await familyId(request, "Wilhelmina")
    if (!SIGNED_OUT.includes(path)) await start(page, id)
    await page.goto(path.replace(":id", id))
    await page.waitForLoadState("networkidle")
    await checkBothWays(page, page.locator("body"))
  })
}

const press = (name: string | RegExp) => (page: Page) => page.getByRole("button", { name, exact: true }).first().click()
const dialog = (page: Page) => page.getByRole("dialog")

/** Windows, menus and tabs: where to go, what to press, and what opens. */
const OPENED: [string, string, ((page: Page) => Promise<void>)[], (page: Page) => Locator][] = [
  ["the menu", "/home", [press("More")], dialog],
  ["the account menu", "/home", [press(/your account/)], (page) => page.getByRole("button", { name: "Sign out" }).locator("..")],
  ["the family tour", "/home", [press("Meet Your Family")], dialog],
  ["editing a profile", "/person/:id", [press("Edit Profile")], dialog],
  ["adding a relationship", "/person/:id", [press("Add Relationship")], dialog],
  ["a life path", "/person/:id", [press("Life Path")], dialog],
  ["the story tab", "/person/:id", [press(/Story & Timeline/), press("Add Timeline Event")], (page) => page.locator("body")],
  ["the gallery tab", "/person/:id", [press(/^Gallery/)], (page) => page.locator("body")],
  ["the details tab", "/person/:id", [press("Details")], (page) => page.locator("body")],
  ["adding a photo", "/media", [press("Upload New Media")], dialog],
  ["a photo's details", "/media", [press(/^IMG/), press("Edit")], dialog],
  ["adding a relative", "/tree/:id", [press("Add relative")], dialog],
  ["the chart's settings", "/chart", [press("Display settings")], (page) => page.locator("div", { has: page.getByRole("heading", { name: "Display" }) }).last()],
  ["the chart's years", "/chart", [press("All Generations")], (page) => page.getByRole("list").filter({ hasText: "Before 1900" })],
  ["the Orbital chart", "/chart", [press("Orbital")], (page) => page.locator("body")],
  ["people on the map", "/map", [press("People")], (page) => page.locator("div", { has: page.getByLabel("Search people") }).filter({ has: page.getByRole("heading", { name: "People" }) }).last()],
  ["asking a question", "/questions", [press("Ask a Question")], (page) => page.locator("body")],
  ["signup codes", "/admin", [press("Signup Codes"), press("New Code")], (page) => page.locator("body")],
  ["the audit log", "/admin", [press("Audit Log")], (page) => page.locator("body")],
]

for (const [what, path, steps, within] of OPENED) {
  test(`${what} works on a phone`, async ({ page, request }) => {
    const id = await familyId(request, "Wilhelmina")
    await start(page, id)
    await page.goto(path.replace(":id", id))
    await page.waitForLoadState("networkidle")
    for (const step of steps) await step(page)
    await page.waitForTimeout(600) // windows slide in
    await checkBothWays(page, within(page))
  })
}

/** Fingers, in steps, each a list of [x, y]. */
async function touch(page: Page, ...steps: [number, number][][]) {
  const client = await page.context().newCDPSession(page)
  const points = (step: [number, number][]) => step.map(([x, y], id) => ({ x, y, id }))
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: points(steps[0]!) })
  for (const step of steps.slice(1)) await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: points(step) })
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
}

test("swiping shows the next photo", async ({ page, request }) => {
  const id = await familyId(request, "Wilhelmina")
  await start(page, id)
  await page.goto(`/person/${id}`)
  await press(/^Gallery/)(page)
  await page.getByRole("button", { name: /^IMG/ }).click()
  await expect(page.getByText("1 / 5")).toBeVisible()
  await touch(page, [[300, 400]], [[200, 400]], [[100, 400]])
  await expect(page.getByText("2 / 5")).toBeVisible()
  await touch(page, [[100, 400]], [[200, 400]], [[300, 400]])
  await expect(page.getByText("1 / 5")).toBeVisible()
})

test("the Orbital chart moves and grows under fingers", async ({ page, request }) => {
  await start(page, await familyId(request, "Wilhelmina"))
  await page.goto("/chart")
  await press("Orbital")(page)
  const centre = page.locator(".touch-none").getByText(/^Wilhelmina/).first()
  await expect(centre).toBeVisible()
  const before = (await centre.boundingBox())!
  await touch(page, [[100, 600]], [[120, 560]], [[140, 540]])
  const moved = (await centre.boundingBox())!
  expect(Math.round(moved.x - before.x)).toBe(40)
  expect(Math.round(moved.y - before.y)).toBe(-60)
  await touch(page, [[150, 560], [210, 560]], [[120, 560], [240, 560]])
  expect((await centre.boundingBox())!.width).toBeGreaterThan(before.width * 1.8)
})

test("the list of users doesn't split words on a tablet", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1024, height: 800 }, hasTouch: true, isMobile: true, baseURL: "http://localhost:4173" })
  const page = await context.newPage()
  await signIn(page)
  // As tight as it gets: a long address, and every button showing
  await page.route("**/api/v1/admin/users", async (route) => {
    const response = await route.fetch()
    const users: object[] = await response.json()
    const email = "bartholomew.featherstone-cholmondeley@a-long-provider.example.com"
    await route.fulfill({ response, json: users.map((u) => ({ ...u, email, linked_person_id: "x" })) })
  })
  await page.goto("/admin")
  const active = page.getByRole("table").getByText("Active", { exact: true }).first()
  expect((await active.boundingBox())!.height).toBeLessThan(30)
  await context.close()
})
