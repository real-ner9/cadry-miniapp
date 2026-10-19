import { expect, type APIRequestContext, type Page } from "@playwright/test";
import ru from "../src/i18n/ru.json" with { type: "json" };

/** Russian UI strings — the mocked Telegram user has language_code "ru". */
export const t = ru;

/** Same identity the web app mocks in telegram/init.ts (seeded Savva). */
export const DEV_USER = { id: 1, first_name: "Savva", username: "savva", language_code: "ru" };

export const SEED = {
  savvaId: "savva-main-user-id-000",
  sarahId: "a1b2c3d4-e5f6-4a5b-8c9d-0e1f2a3b4c5d",
  sarahName: "Sarah Chen",
  emilyName: "Emily Rodriguez",
};

export function devInitData(user = DEV_USER): string {
  return new URLSearchParams([
    ["user", JSON.stringify(user)],
    ["auth_date", String(Math.floor(Date.now() / 1000))],
    ["hash", "dev"],
  ]).toString();
}

export async function apiLogin(request: APIRequestContext): Promise<string> {
  const res = await request.post("/api/auth/telegram", { data: { initData: devInitData() } });
  expect(res.ok()).toBeTruthy();
  const json = await res.json();
  return json.data.token as string;
}

export async function api(request: APIRequestContext, token: string, method: "get" | "post" | "put" | "delete", path: string, data?: unknown) {
  const res = await request[method](`/api${path}`, { headers: { Authorization: `Bearer ${token}` }, data });
  return { status: res.status(), json: await res.json().catch(() => null) };
}

/** Put the shared dev account back to "just signed up". */
export async function resetDevUser(request: APIRequestContext): Promise<string> {
  const token = await apiLogin(request);
  const r = await api(request, token, "post", "/onboarding/dev-reset");
  expect(r.status).toBe(200);
  return token;
}

export async function shot(page: Page, name: string) {
  // Let enter animations settle, then capture the viewport (fixed header/nav
  // render once per capture, so a full-page shot would float them mid-page).
  await page.waitForTimeout(400);
  await page.screenshot({ path: `e2e/screenshots/${name}.png`, fullPage: false });
}

/** The pre-React splash is removed once auth settles. */
export async function waitForApp(page: Page) {
  await expect(page.locator("#__splash__")).toHaveCount(0, { timeout: 15_000 });
}
