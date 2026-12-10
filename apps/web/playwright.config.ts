import { defineConfig, devices } from "@playwright/test";

/**
 * E2E against the dev servers (web :3002 proxies /api → :3003; media comes through /api/media).
 * The web app runs with its mocked Telegram user (the dev account from apps/api/.env, DEV_TELEGRAM_*) and the
 * API accepts that unsigned initData because ALLOW_UNSIGNED_INIT_DATA=true.
 * Requests carry X-Cadry-No-AI, so AI features answer from the keyword fallback
 * (search) or with their "AI unavailable" state (analysis, compare, review).
 * Tests share one account and mutate it, so they run serially; the "narrow"
 * project repeats the suite at 320px to catch layout overflow.
 */
export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/setup.ts",
  globalTeardown: "./e2e/teardown.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 40_000,
  expect: { timeout: 10_000 },
  reporter: [["list"], ["html", { open: "never", outputFolder: "e2e/report" }]],
  outputDir: "e2e/test-results",
  use: {
    baseURL: "http://localhost:3002",
    // Switches the web app's test mode on (src/lib/testMode.ts): a mocked
    // Telegram user and the shortcuts that stand in for the bot and for paying.
    // Without the flag the dev servers behave like production.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: "http://localhost:3002",
          localStorage: [{ name: "cadry:e2e", value: "1" }],
        },
      ],
    },
    locale: "ru-RU",
    // Keep runs free and deterministic: the dev API skips Claude and ranks by keywords
    extraHTTPHeaders: { "X-Cadry-No-AI": "1" },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    // The mini app on a phone; the employer workspace and the landing page are checked on a desktop instead
    { name: "pixel", use: { ...devices["Pixel 5"] }, testIgnore: /(hr|landing)\.spec/ },
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }, testMatch: /(hr|landing)\.spec/ },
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
