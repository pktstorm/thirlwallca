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

async function signIn(page: Page) {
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
