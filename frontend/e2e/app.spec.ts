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
