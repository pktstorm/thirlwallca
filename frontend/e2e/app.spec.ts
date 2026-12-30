import { expect, test as base, type Page } from "@playwright/test"

const TILE = Buffer.from(
  "R0lGODlhAQABAIAAAMLCwgAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==",
  "base64",
)

/** Signs in with a token the development API accepts, and fails on any app error. */
const test = base.extend<{ problems: string[] }>({
  problems: [
    async ({ page, context, baseURL }, use) => {
      const problems: string[] = []
      page.on("pageerror", (e) => problems.push(`page error: ${e.message}`))
      page.on("console", (m) => {
        if (m.type() === "error") problems.push(`console: ${m.text()}`)
      })
      page.on("response", (r) => {
        if (r.url().includes("/api/") && r.status() >= 400) problems.push(`${r.status()} ${r.url()}`)
      })
      // Nothing outside this machine, so other people's sites can't fail the test
      await context.route(
        (url) => url.origin !== baseURL && url.protocol.startsWith("http"),
        (route) =>
          route.request().resourceType() === "stylesheet"
            ? route.fulfill({ contentType: "text/css", body: "" })
            : route.fulfill({
                contentType: "image/gif",
                headers: { "access-control-allow-origin": "*" },
                body: TILE,
              }),
      )
      await use(problems)
      expect(problems).toEqual([])
    },
    { auto: true },
  ],
})

const encode = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url")
const token = (token_use: string) =>
  `${encode({ alg: "RS256", kid: "e2e" })}.${encode({
    sub: "dev-user",
    token_use,
    client_id: "e2e",
    username: "dev",
    iat: 1700000000,
    exp: 4100000000,
  })}.c2ln`

async function signIn(page: Page) {
  await page.addInitScript(
    ([access, id]) => {
      const key = "CognitoIdentityServiceProvider.e2e"
      localStorage.setItem(`${key}.LastAuthUser`, "dev")
      localStorage.setItem(`${key}.dev.accessToken`, access!)
      localStorage.setItem(`${key}.dev.idToken`, id!)
      localStorage.setItem(`${key}.dev.refreshToken`, "e2e")
      localStorage.setItem(`${key}.dev.clockDrift`, "0")
    },
    [token("access"), token("id")],
  )
}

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
  const made = await request.post("http://127.0.0.1:8000/api/v1/persons", {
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
