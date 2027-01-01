import { API, expect, familyId, signIn, test, token } from "./helpers"

test("signed-out visitors are sent to the login page", async ({ page }) => {
  await page.goto("/home")
  await expect(page).toHaveURL(/\/login/)
})

test("tapping a relative in the tree moves to them", async ({ page }) => {
  await signIn(page)
  await page.goto("/tree/everyone")
  await page.getByRole("link", { name: /Clara Testperson/ }).first().click()
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Clara")
  await page.getByRole("region", { name: "Parents" }).getByText(/Arthur/).click()
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Arthur")
})

test("the chart draws the family", async ({ page }) => {
  await signIn(page)
  await page.goto("/chart")
  await expect(page.locator(".react-flow__node").first()).toBeVisible()
  await expect(page.locator(".react-flow__edge").first()).toBeAttached()
})

test("the map draws, with its worker running", async ({ page }) => {
  await signIn(page)
  const worker = page.waitForEvent("worker")
  await page.goto("/map")
  await expect(page.locator("canvas.maplibregl-canvas")).toBeVisible()
  await worker
  // Give a worker that fails to load time to report it
  await page.waitForLoadState("networkidle")
  await expect.poll(() => page.workers().length).toBeGreaterThan(0)
})

for (const path of [
  "/home", "/search", "/related", "/stats", "/calendar", "/questions", "/research",
  "/traditions", "/media", "/events", "/family-stories", "/settings", "/admin",
]) {
  test(`${path} loads without errors`, async ({ page }) => {
    await signIn(page)
    await page.goto(path)
    await page.waitForLoadState("networkidle")
    await expect(page).toHaveURL(new RegExp(`${path}$`))
    await expect(page.locator("#root")).not.toBeEmpty()
  })
}

test("a wrong address says so, and leads home", async ({ page }) => {
  await signIn(page)
  await page.goto("/no-such-page")
  await expect(page).toHaveTitle(/can't find that page/)
  await page.getByRole("link", { name: "Go to the home page" }).click()
  await expect(page).toHaveURL(/\/home$/)
  await expect(page).toHaveTitle("Home · Thirlwall.ca")
})

test("a save that fails says why", async ({ page, problems }) => {
  await signIn(page)
  await page.route("**/api/v1/research", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 409, json: { detail: "The archive is closed today." } })
      : route.fallback(),
  )
  await page.goto("/research")
  await page.getByRole("button", { name: "Add Note" }).click()
  await page.getByPlaceholder("Research topic or question").fill("Where was Arthur born?")
  await page.getByPlaceholder(/What you know/).fill("Perhaps Hexham")
  await page.getByRole("button", { name: "Save Note" }).click()
  await expect(page.getByText("The archive is closed today.")).toBeVisible()
  problems.length = 0 // the failure above was the point
})

test("a page that can't load offers to try again", async ({ page, problems }) => {
  await signIn(page)
  let broken = true
  await page.route("**/api/v1/traditions*", (route) => (broken ? route.fulfill({ status: 422, json: { detail: "No" } }) : route.fallback()))
  await page.goto("/traditions")
  await expect(page.getByRole("alert")).toContainText("couldn't load")
  broken = false
  await page.getByRole("button", { name: "Try again" }).click()
  await expect(page.getByRole("alert")).toBeHidden()
  problems.length = 0 // the failure above was the point
})

test("someone with no relatives isn't stuck loading, and moving between their pages works", async ({ page, request }) => {
  await signIn(page)
  const made = await request.post(`${API}/persons`, {
    headers: { Authorization: `Bearer ${token("id")}` },
    data: { first_name: "Solo", last_name: "Testperson", birth_date: "1946-01-01" },
  })
  const { id } = await made.json()
  await page.goto(`/person/${id}`)
  await expect(page).toHaveTitle(/Solo Testperson/)
  await expect(page.getByText("Loading relationships")).toBeHidden()
  await expect(page.getByText("January 1, 1946").first()).toBeVisible()
  // These pages share what they have loaded about a person
  await page.goto(`/person/${id}/story`)
  await expect(page.getByText(/No published story yet/)).toBeVisible()
  await page.goto(`/person/${id}/story-edit`)
  await page.goBack()
  await expect(page.getByText(/No published story yet/)).toBeVisible()
})

test("a recipe opens", async ({ page }) => {
  await signIn(page)
  await page.goto("/traditions")
  await page.getByText("Christmas pudding").first().click()
  await expect(page.getByText("Stir on the last Sunday before Advent.")).toBeVisible()
})

test("a relative who couldn't be connected isn't added twice", async ({ page, request, problems }) => {
  await signIn(page)
  let fail = true
  await page.route("**/api/v1/relationships", (route) =>
    fail && route.request().method() === "POST"
      ? route.fulfill({ status: 409, json: { detail: "Please check the dates." } })
      : route.fallback(),
  )
  const added: string[] = []
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/persons")) added.push(r.url())
  })
  await page.goto(`/tree/${await familyId(request)}`)
  await page.getByRole("button", { name: "Add relative" }).first().click()
  const choice = page.getByRole("button", { name: /child/i }).first()
  if (await choice.isVisible()) await choice.click()
  const form = page.getByRole("dialog")
  await form.getByLabel(/First Name/).fill("Dora")
  await form.getByLabel(/Last Name/).fill("Testperson")

  // Typed things aren't thrown away by a stray key or tap
  await page.keyboard.press("Escape")
  await expect(page.getByRole("alertdialog")).toContainText("Leave without saving?")
  await page.getByRole("button", { name: "Cancel" }).last().click()
  await expect(form.getByLabel(/First Name/)).toHaveValue("Dora")

  const save = form.locator("button[type=submit]")
  await save.click()
  await expect(form).toContainText("Dora was added, but not connected")
  fail = false
  await save.click()
  await expect(form).toBeHidden()
  expect(added).toHaveLength(1)
  problems.length = 0 // the failure above was the point
})

test("deleting asks first", async ({ page, request }) => {
  await signIn(page)
  const deleted: string[] = []
  page.on("request", (r) => {
    if (r.method() === "DELETE") deleted.push(r.url())
  })
  await page.goto(`/person/${await familyId(request)}`)
  await page.getByRole("button", { name: "Delete", exact: true }).click()
  await expect(page.getByRole("alertdialog")).toContainText("Delete Clara Testperson?")
  await page.getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByRole("alertdialog")).toBeHidden()
  expect(deleted).toEqual([])
})

test("viewers are told when something is for editors", async ({ page }) => {
  await signIn(page)
  await page.route("**/api/v1/auth/me", async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), role: "viewer" } })
  })
  await page.goto("/family-stories/new")
  await expect(page.getByRole("heading", { name: "Only editors can add this" })).toBeVisible()
})

test("writing a life story, and talking about it", async ({ page, request, problems }) => {
  const headers = { Authorization: "Bearer dev" }
  const created = await request.post(`${API}/persons`, { headers, data: { first_name: "Edith", last_name: "Storyteller" } })
  const { id } = await created.json()
  await signIn(page)
  await page.goto(`/person/${id}/story-edit`)

  // Leaving asks first
  await page.getByLabel("Story title").fill("From the farm to the city")
  await page.getByRole("link", { name: /Back to Edith/ }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByLabel("Story title")).toHaveValue("From the farm to the city")

  const story = page.getByRole("textbox", { name: "Story", exact: true })
  await story.click()
  await page.keyboard.type("She was born on a farm.")
  await page.keyboard.press("Enter")
  await page.getByRole("button", { name: "Heading" }).click()
  await page.keyboard.type("The city")
  await page.keyboard.press("Enter")
  await page.getByRole("button", { name: "Bold" }).click()
  await page.keyboard.type("Then she moved.")
  await expect(page.getByText("Draft saved")).toBeVisible({ timeout: 10_000 })

  await page.getByLabel(/Show this story to the family/).check()
  await page.getByRole("button", { name: "Save", exact: true }).click()
  await expect(page.getByText("Saved, and shown to the family")).toBeVisible()
  const saved = await (await request.get(`${API}/stories?person_id=${id}`, { headers })).json()
  expect(saved).toHaveLength(1)

  // Opening it again saves nothing by itself
  const writes: string[] = []
  page.on("request", (r) => {
    if (r.method() === "PUT") writes.push(r.url())
  })
  await page.reload()
  await expect(story).toContainText("She was born on a farm.")
  await page.waitForTimeout(3500)
  expect(writes).toEqual([])

  await page.getByRole("link", { name: "See the page" }).click()
  await expect(page.locator(".story-text p").first()).toHaveText("She was born on a farm.")
  await expect(page.getByRole("heading", { name: "The city", exact: true })).toBeVisible()
  await expect(page.locator(".story-text strong")).toHaveText("Then she moved.")

  // A comment that couldn't be sent is still there to send again
  let fail = true
  await page.route("**/api/v1/comments", (route) =>
    fail && route.request().method() === "POST" ? route.fulfill({ status: 500, json: { detail: "Down" } }) : route.fallback(),
  )
  const comment = page.getByLabel(/Share your thoughts/)
  await comment.fill("I remember that farm.")
  await page.getByRole("button", { name: "Post" }).click()
  await expect.poll(() => problems).toHaveLength(2) // the request, and the browser's note about it
  await expect(page.getByRole("button", { name: "Post", exact: true })).toBeEnabled()
  await expect(comment).toHaveValue("I remember that farm.")
  fail = false
  problems.length = 0
  await page.getByRole("button", { name: "Post", exact: true }).click()
  await expect(comment).toHaveValue("")
  await expect(page.getByText("I remember that farm.")).toBeVisible()
  await expect(page.getByText("(you)")).toBeVisible()
  await expect(page.getByText("Family member")).toBeHidden()

  const liked = page.waitForResponse((r) => r.url().endsWith("/like")) // it shows before it's saved
  await page.getByRole("button", { name: "Like, 0 so far" }).click()
  await liked
  await page.reload()
  await expect(page.getByRole("button", { name: "Unlike, 1 so far" })).toBeVisible()
})

test("documents, recordings and films open", async ({ page }) => {
  await signIn(page)
  const kinds = { document: "pdf", video: "mp4", audio: "mp3" }
  await page.route("**/api/v1/media?**", (route) =>
    route.fulfill({
      json: Object.entries(kinds).map(([media_type, ending], i) => ({
        id: `00000000-0000-0000-0000-00000000000${i}`, title: `The ${media_type}`, description: null, media_type,
        s3_key: `media/x/${media_type}.${ending}`, s3_bucket: "b", thumbnail_s3_key: null, file_size_bytes: 1, mime_type: null,
        width: null, height: null, duration_seconds: null, date_taken: "1946-01-01", date_taken_approx: false, location_id: null,
        uploaded_by: "x", status: "approved", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
      })),
    }),
  )
  await page.route("**/api/v1/media/*/tags", (route) => route.fulfill({ json: [] }))
  await page.goto("/media")

  await page.getByRole("button", { name: "The document" }).click()
  await expect(page.getByRole("link", { name: "Open the document" })).toHaveAttribute("href", /document\.pdf/)
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "The video" }).click()
  await expect(page.getByRole("dialog").locator("video")).toBeVisible()
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "The audio" }).click()
  await expect(page.getByRole("dialog").locator("audio")).toBeVisible()
  await expect(page.getByRole("dialog")).toContainText("January 1, 1946")
})

test.describe("as someone in the tree", () => {
  test.beforeEach(async ({ page, request }) => {
    await signIn(page)
    const id = await familyId(request)
    await page.route("**/api/v1/auth/me", async (route) => {
      const response = await route.fetch()
      await route.fulfill({ response, json: { ...(await response.json()), linked_person_id: id } })
    })
  })

  test("the family tour meets everyone, on a phone too", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto("/home")
    await page.getByRole("button", { name: "Meet Your Family" }).click()
    const tour = page.getByRole("dialog")
    await expect(tour).toContainText("Clara Testperson")
    await tour.getByRole("button", { name: "Next" }).click()
    await expect(tour).toContainText("Your parents")
    await expect(tour).toContainText("Arthur Testperson")
    await expect(tour).not.toContainText("Living")
  })

  test("two other people can be compared", async ({ page }) => {
    await page.goto("/related")
    await expect(page.getByText("Clara Testperson")).toBeVisible()
    await page.getByRole("button", { name: "Choose someone else" }).click()
    await page.getByLabel("Person 1").fill("Arthur")
    await page.getByRole("button", { name: /Arthur Testperson/ }).click()
    await page.getByLabel("Person 2").fill("Beatrice")
    await page.getByRole("button", { name: /Beatrice Testperson/ }).click()
    await expect(page.getByText("Connection Path")).toBeVisible()
  })
})

test("search filters cover the whole family", async ({ page }) => {
  await signIn(page)
  await page.goto("/search")
  const filters = page.getByRole("complementary", { name: "Filters" })
  await filters.getByLabel("From").fill("1900")
  await filters.getByLabel("To").fill("1901")
  await expect(page.getByText("1 result", { exact: true })).toBeVisible()
  await expect(page.getByRole("link", { name: "Arthur Testperson" })).toBeVisible()
  await filters.getByRole("button", { name: "Clear all" }).click()
  await expect(page.getByText("Start Your Search")).toBeVisible()
})

test("the map's controls are there on a phone, and open on someone", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signIn(page)
  await page.goto("/map")
  await expect(page.getByRole("button", { name: "Everyone" })).toBeVisible()
  await expect(page.getByText("Layers")).toBeVisible()
  await page.goto(`/map?person=${await familyId(request)}`)
  await expect(page.getByRole("button", { name: "My Journey" })).toHaveAttribute("aria-pressed", "true")
})

test("half-typed memories stay with the person they are about", async ({ page, request }) => {
  await signIn(page)
  const id = await familyId(request)
  await page.goto(`/person/${id}`)
  await page.getByRole("button", { name: "Share a Memory" }).click()
  await page.getByLabel(/^Your memory of/).fill("Only about the first one")
  await page.locator(`main a[href^="/person/"], section a[href^="/person/"]`).filter({ hasNot: page.locator(`[href="/person/${id}"]`) })
    .and(page.locator(`a:not([href*="${id}"])`)).first().click()
  await expect(page).not.toHaveURL(new RegExp(id))
  await expect(page.getByRole("button", { name: "Share a Memory" })).toBeVisible()
  await expect(page.getByLabel(/^Your memory of/)).toHaveCount(0)
})

test("editing a family story twice starts from the latest version, and leaving asks first", async ({ page, request }) => {
  const made = await request.post(`${API}/family-stories`, {
    headers: { Authorization: "Bearer test" },
    data: { title: "The Old Mill", subtitle: "By the beck", content: "First version", category: "place", published: true },
  })
  const story: { id: string; slug: string } = await made.json()
  await signIn(page)
  await page.goto(`/family-stories/${story.slug}`)
  const edit = async (from: string, to: string) => {
    await page.getByRole("link", { name: /edit/i }).or(page.getByRole("button", { name: /edit/i })).first().click()
    await expect(page.getByLabel("Story Content *")).toHaveValue(from)
    await page.getByLabel("Story Content *").fill(to)
  }
  await edit("First version", "Second version")
  await page.getByLabel("Subtitle").fill("")
  await page.getByRole("button", { name: "Save Changes" }).click()
  await expect(page.getByText("Second version")).toBeVisible()
  await expect(page.getByText("By the beck")).toHaveCount(0)
  await edit("Second version", "Third version")
  await page.getByRole("button", { name: "Cancel" }).click()
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click()
  await expect(page.getByLabel("Story Content *")).toHaveValue("Third version")
})

test("a dropped connection doesn't throw away what is on the screen", async ({ page, request, problems }) => {
  await signIn(page)
  await page.goto(`/person/${await familyId(request)}`)
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
  await page.getByRole("button", { name: /edit/i }).first().click()
  await page.getByLabel("Occupation").fill("Lighthouse keeper")
  // Saving a home refreshes the page behind the form
  await page.getByRole("button", { name: "Add Residence" }).click()
  await page.getByPlaceholder("City").last().fill("Whitby")
  let refused = 0
  await page.route("**/api/v1/persons/*", (route) => {
    refused++
    return route.abort()
  })
  await page.getByRole("button", { name: "Save Residence" }).click()
  await expect.poll(() => refused, { timeout: 15_000 }).toBeGreaterThanOrEqual(3)
  await page.waitForTimeout(300)
  await expect(page.getByLabel("Occupation")).toHaveValue("Lighthouse keeper")

  // The main button also saves a home that is still being typed
  await page.unroute("**/api/v1/persons/*")
  await page.getByRole("button", { name: "Add Residence" }).click()
  await page.getByPlaceholder("Country").last().fill("Scotland")
  await page.getByRole("button", { name: "Save Changes" }).click()
  await expect(page.getByLabel("Occupation")).toHaveCount(0)
  await expect(page.getByText("Lighthouse keeper").first()).toBeVisible()
  await expect(page.getByText("Scotland").first()).toBeVisible()
  problems.length = 0
})

test("the calendar shows birthdays on their day", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-09-10T12:00:00"))
  await signIn(page)
  await page.goto("/calendar")
  while ((await page.getByRole("heading", { level: 2 }).textContent()) !== "January 2026")
    await page.getByRole("button", { name: "Previous month" }).click()
  const day = page.getByRole("region", { name: "January 1" })
  await expect(day).toContainText("Clara Testperson • Born 1930")

  await page.setViewportSize({ width: 360, height: 740 })
  await page.getByRole("link", { name: /^January 1, \d+ events$/ }).click()
  await expect(day).toBeInViewport()
  await day.getByRole("link", { name: /Clara/ }).click()
  await expect(page).toHaveURL(/\/person\//)
})
