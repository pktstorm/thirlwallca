import { defineConfig } from "@playwright/test"

const database =
  process.env.E2E_DATABASE_URL ??
  "postgresql+asyncpg://thirlwall:thirlwall_dev@localhost:5432/thirlwall_e2e"

// Runs the built site against the real API. With no Cognito pool configured the
// API signs everyone in as a development admin, so no AWS access is needed.
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  workers: 2,
  globalSetup: "./e2e/seed.ts",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:4173",
    trace: "retain-on-failure",
    launchOptions: { executablePath: process.env.E2E_CHROMIUM || undefined },
  },
  webServer: [
    {
      command: "poetry run alembic upgrade head && poetry run uvicorn app.main:app --port 8000",
      cwd: "../backend",
      env: { DATABASE_URL: database, COGNITO_USER_POOL_ID: "" },
      url: "http://localhost:8000/api/v1/health",
      reuseExistingServer: false,
    },
    {
      command: "yarn vite preview --outDir dist-e2e --port 4173 --strictPort",
      url: "http://localhost:4173",
      reuseExistingServer: false,
    },
  ],
})
