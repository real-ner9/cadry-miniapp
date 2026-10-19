import { defineConfig, devices } from "@playwright/test";

/**
 * E2E against the dev servers (web :3002 proxies /api → :3003 and /s3 → MinIO).
 * The web app runs with its mocked Telegram user (Savva, telegramId=1) and the
 * API accepts that unsigned initData because ALLOW_UNSIGNED_INIT_DATA=true.
 * Tests share one account and mutate it, so they run serially; the "narrow"
 * project repeats the suite at 320px to catch layout overflow.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 40_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "e2e/report" }]],
  outputDir: "e2e/test-results",
  use: {
    baseURL: "http://localhost:3002",
    locale: "ru-RU",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "pixel", use: { ...devices["Pixel 5"] } },
    {
      name: "narrow",
      use: { ...devices["Pixel 5"], viewport: { width: 320, height: 640 } },
      testIgnore: /i18n/,
    },
  ],
  webServer: [
    {
      command: "npm run dev",
      cwd: "../api",
      url: "http://localhost:3003/health",
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      command: "npm run dev",
      url: "http://localhost:3002",
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
