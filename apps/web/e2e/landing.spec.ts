import { test, expect } from "@playwright/test";
import { t, expectNoHorizontalOverflow, shot } from "./helpers";

/**
 * The public landing page, one version per audience. In production it's what
 * a browser outside Telegram gets at "/"; the dev servers show it under
 * /landing. Runs on a desktop and at 320px.
 */
const L = t.landing;

test("landing for employers leads to the workspace", async ({ page }) => {
  await page.goto("/landing/employers");
  await expect(
    page.getByRole("heading", { level: 1, name: L.employers.hero.title }),
  ).toBeVisible();
  await expect(page).toHaveTitle(L.employers.pageTitle);

  // The first way in is the browser workspace, the bot comes second
  await expect(
    page.getByRole("link", { name: L.employers.hero.cta }).first(),
  ).toHaveAttribute("href", "/hr");
  await expect(
    page.getByRole("link", { name: L.employers.hero.cta2 }).first(),
  ).toHaveAttribute("href", /^https:\/\/t\.me\/\w+\?start=web$/);

  for (const title of [
    L.employers.how.title,
    L.employers.features.f1Title,
    L.principles.title,
    L.employers.final.title,
  ])
    await expect(page.getByRole("heading", { name: title })).toBeVisible();

  // The documents are reachable without signing in
  await expect(
    page.getByRole("link", { name: L.footer.privacy }),
  ).toHaveAttribute("href", "/legal/privacy");

  await expectNoHorizontalOverflow(page);
  await shot(page, "landing-01-employers");
});

test("landing for job seekers leads to the bot, and the switch changes the version", async ({
  page,
}) => {
  await page.goto("/landing/employers");
  await page.getByRole("button", { name: L.switch.candidates }).click();
  await expect(page).toHaveURL(/\/landing\/candidates$/);
  await expect(
    page.getByRole("heading", { level: 1, name: L.candidates.hero.title }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: L.switch.candidates }),
  ).toHaveAttribute("aria-pressed", "true");

  await expect(
    page.getByRole("link", { name: L.candidates.hero.cta }).first(),
  ).toHaveAttribute("href", /^https:\/\/t\.me\/\w+\?start=web$/);
  await expect(
    page.getByRole("heading", { name: L.candidates.features.f4Title }),
  ).toBeVisible();

  await expectNoHorizontalOverflow(page);
  await shot(page, "landing-02-candidates");

  // The link under the last call to action goes back to the other version
  await page.getByRole("button", { name: L.candidates.other }).click();
  await expect(page).toHaveURL(/\/landing\/employers$/);

  // The language switch re-renders the page in English
  await page.getByRole("button", { name: "English" }).click();
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "The first interview comes with the application",
    }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
