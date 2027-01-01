import { expect, test as base, type APIRequestContext, type Page } from "@playwright/test"

const TILE = Buffer.from(
  "R0lGODlhAQABAIAAAMLCwgAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==",
  "base64",
)

/** Signs in with a token the development API accepts, and fails on any app error. */
export const test = base.extend<{ problems: string[] }>({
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
export const token = (token_use: string) =>
  `${encode({ alg: "RS256", kid: "e2e" })}.${encode({
    sub: "dev-user",
    token_use,
    client_id: "e2e",
    username: "dev",
    iat: 1700000000,
    exp: 4100000000,
  })}.c2ln`

export async function signIn(page: Page) {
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

export { expect }

export const API = "http://127.0.0.1:8000/api/v1"

/** The surname of the big family, for tests about small screens. */
export const BIG_FAMILY = "Featherstone-Cholmondeley"

/** Someone in the middle of the test family. */
export async function familyId(request: APIRequestContext, name = "Clara"): Promise<string> {
  const people: { id: string; first_name: string }[] = await (
    await request.get(`${API}/search`, { params: { q: name }, headers: { Authorization: `Bearer ${token("id")}` } })
  ).json()
  return people[0]!.id
}
