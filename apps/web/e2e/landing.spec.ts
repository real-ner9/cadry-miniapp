import { test, expect } from "@playwright/test";
import { t, expectNoHorizontalOverflow, shot } from "./helpers";

/**
 * The public landing page. In production it's what a browser outside Telegram
 * gets at "/"; the dev servers show it at /landing. Runs on a desktop and at 320px.
 */
test("landing explains the product and links to the bot and the workspace", async ({
  page,
}) => {
  await page.goto("/landing");
  await expect(
    page.getByRole("heading", { level: 1, name: t.landing.hero.title }),
  ).toBeVisible();

  // Both ways in: the bot (from the API's public config) and the workspace
  const open = page.getByRole("link", { name: t.landing.hero.cta }).first();
  await expect(open).toHaveAttribute("href", /^https:\/\/t\.me\/\w+\?start=web$/);
  await expect(
    page.getByRole("link", { name: t.landing.hero.ctaEmployer }).first(),
  ).toHaveAttribute("href", "/hr");

  for (const title of [
    t.landing.how.title,
    t.landing.sides.candidatesTitle,
    t.landing.sides.employersTitle,
    t.landing.principles.title,
    t.landing.final.title,
  ])
    await expect(page.getByRole("heading", { name: title })).toBeVisible();

  // The documents are reachable without signing in
  await expect(
    page.getByRole("link", { name: t.landing.footer.privacy }),
  ).toHaveAttribute("href", "/legal/privacy");

  await expectNoHorizontalOverflow(page);
  await shot(page, "landing-01");

  // The language switch re-renders the page in English
  await page.getByRole("button", { name: "English" }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: "A video note instead of a cover letter" }),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
});
