import { readFileSync } from "node:fs";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import ru from "../src/i18n/ru.json" with { type: "json" };

/** Russian UI strings — the mocked Telegram user has language_code "ru". */
export const t = ru;

/** apps/api/.env, where the dev account is configured (DEV_TELEGRAM_*). */
function apiEnv(): Record<string, string> {
  try {
    const text = readFileSync(new URL("../../api/.env", import.meta.url), "utf8");
    return Object.fromEntries(
      text
        .split(/\r?\n/)
        .map((line) => line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/))
        .filter((m): m is RegExpMatchArray => m !== null)
        .map((m) => [m[1], m[2].replace(/^(["'])(.*)\1$/, "$2")]),
    );
  } catch {
    return {};
  }
}

const env = apiEnv();

/** The dev account: the same identity the web app mocks (vite.config.ts) and the seed keeps. */
export const DEV_USER = {
  id: Number(env.DEV_TELEGRAM_ID) || 1,
  first_name: env.DEV_TELEGRAM_NAME || "Dev",
  username: (env.DEV_TELEGRAM_USERNAME || "dev_user").replace(/^@/, ""),
  language_code: "ru",
};

/** People and vacancies from the seed (apps/api/cmd/seed/seed_data.json) the tests rely on. */
export const SEED = {
  /** Has a video note and a resume, applied to the dev account's first vacancy */
  candidateId: "a1b2c3d4-e5f6-4a5b-8c9d-0e1f2a3b4c5d",
  candidateName: "Анна Соколова",
  /** The only person with this first name */
  searchName: "Камила",
  searchFullName: "Камила Юсупова",
  /** Has not applied to any of the dev account's vacancies */
  strangerName: "Даниил Попов",
  /** The dev account's vacancy that has applicants */
  vacancyId: "dev-vacancy-001",
  /** A heading every seeded resume has */
  resumeHeading: "ОПЫТ РАБОТЫ",
};

/** A second account for flows that need another person (applicant, vacancy owner) */
export const OTHER_USER = { id: 900030, first_name: "Ivan", username: "ivan_e2e", language_code: "ru" };

export function devInitData(user: { id: number; first_name: string } = DEV_USER): string {
  return new URLSearchParams([
    ["user", JSON.stringify(user)],
    ["auth_date", String(Math.floor(Date.now() / 1000))],
    ["hash", "dev"],
  ]).toString();
}

export async function apiLogin(request: APIRequestContext, user: { id: number; first_name: string } = DEV_USER): Promise<string> {
  const res = await request.post("/api/auth/telegram", { data: { initData: devInitData(user) } });
  expect(res.ok()).toBeTruthy();
  const json = await res.json();
  return json.data.token as string;
}

export async function api(request: APIRequestContext, token: string, method: "get" | "post" | "put" | "delete", path: string, data?: unknown) {
  const res = await request[method](`/api${path}`, { headers: { Authorization: `Bearer ${token}` }, data });
  return { status: res.status(), json: await res.json().catch(() => null) };
}

/** The signed-in account's id and the name the app shows for it. */
export async function whoAmI(request: APIRequestContext, token: string): Promise<{ id: string; name: string }> {
  const me = (await api(request, token, "get", "/auth/me")).json.data as { id: string; name: string | null; tgFirstName: string };
  return { id: me.id, name: me.name || me.tgFirstName };
}

/** Put the shared dev account back to "just signed up". */
export async function resetDevUser(request: APIRequestContext): Promise<string> {
  const token = await apiLogin(request);
  const r = await api(request, token, "post", "/onboarding/dev-reset");
  expect(r.status).toBe(200);
  return token;
}

/** Switch the dev account's plan without paying (dev-only endpoint); also clears today's AI usage. */
export async function setDevPlan(request: APIRequestContext, plan: "free" | "pro" | "max"): Promise<void> {
  const token = await apiLogin(request);
  const r = await api(request, token, "post", "/billing/dev-activate", { plan });
  expect(r.status).toBe(200);
}

/**
 * Tops the dev account's shortlist up to `atLeast` people. Tests remove
 * entries, so they can't count on the ones the seed made.
 */
export async function ensureShortlist(request: APIRequestContext, atLeast: number): Promise<void> {
  const token = await apiLogin(request);
  const listed = (await api(request, token, "get", "/shortlist")).json.data as unknown[];
  let missing = atLeast - listed.length;
  if (missing <= 0) return;
  const me = await whoAmI(request, token);
  const people = (await api(request, token, "get", "/search/people?q=")).json.data.users as { id: string; shortlist: unknown }[];
  for (const person of people) {
    if (missing === 0) break;
    if (person.shortlist || person.id === me.id) continue;
    const r = await api(request, token, "put", `/shortlist/${person.id}`, { stage: "new" });
    expect(r.status).toBe(200);
    missing--;
  }
  expect(missing, "not enough people to shortlist").toBe(0);
}

/** Fails when the page scrolls horizontally — the classic mobile layout bug. */
export async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const d = document.documentElement;
    return Math.max(d.scrollWidth, document.body.scrollWidth) - d.clientWidth;
  });
  expect(overflow, "page overflows horizontally").toBeLessThanOrEqual(0);
}

export async function shot(page: Page, name: string) {
  // Let enter animations settle, then capture the viewport (fixed header/nav
  // render once per capture, so a full-page shot would float them mid-page).
  await page.waitForTimeout(400);
  const width = page.viewportSize()?.width ?? 0;
  const suffix = width && width < 390 ? `-${width}` : "";
  await page.screenshot({ path: `e2e/screenshots/${name}${suffix}.png`, fullPage: false });
  await expectNoHorizontalOverflow(page);
}

/** The pre-React splash is removed once auth settles. */
export async function waitForApp(page: Page) {
  await expect(page.locator("#__splash__")).toHaveCount(0, { timeout: 15_000 });
  await expectNoHorizontalOverflow(page);
}

/** Minimal single-page PDF with a text layer, for upload tests. */
export function tinyPdf(text: string): Buffer {
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  const stream = `BT /F1 14 Tf 20 150 Td (${text}) Tj ET`;
  objs[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let out = "%PDF-1.4\n";
  const offs: number[] = [];
  objs.forEach((o, i) => {
    offs.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, "latin1");
}
