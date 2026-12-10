import { test, expect } from "@playwright/test";
import {
  t,
  SEED,
  OTHER_USER,
  whoAmI,
  resetDevUser,
  waitForApp,
  shot,
  apiLogin,
  api,
} from "./helpers";

/**
 * Employer workspace (/hr): sign-in, consent, vacancies with video-note
 * answers, search and the shortlist board. Runs on a desktop and at 320px.
 */
test.describe.configure({ mode: "serial" });

const VACANCY = "Shift lead, coffee bar";

async function cleanup(request: Parameters<typeof apiLogin>[0]) {
  const dev = await apiLogin(request);
  const list = (
    await api(request, dev, "get", `/vacancies?userId=${(await whoAmI(request, dev)).id}`)
  ).json.data as { id: string; title: string }[];
  for (const v of list.filter((v) => v.title === VACANCY))
    await api(request, dev, "delete", `/vacancies/${v.id}`);
}

test.beforeAll(async ({ request }) => {
  // Back to a fresh account: the workspace asks for consent too
  await resetDevUser(request);
  await api(request, await apiLogin(request), "post", "/billing/dev-activate", {
    plan: "max",
  });
  await cleanup(request);

  // A vacancy with questions and one applicant who answered them
  const dev = await apiLogin(request);
  const created = await api(request, dev, "post", "/vacancies", {
    title: VACANCY,
    description: "Run the morning shift, train new baristas.",
    questions: [
      "Why do you want to lead a shift?",
      "How do you train a newcomer?",
    ],
  });
  const ivan = await apiLogin(request, OTHER_USER);
  await api(request, ivan, "post", "/onboarding/dev-verify");
  await api(request, ivan, "post", "/onboarding/complete", {
    name: "Ivan Petrov",
    title: "Barista",
  });
  await api(request, ivan, "post", `/vacancies/${created.json.data.id}/apply`);
  await api(
    request,
    ivan,
    "post",
    `/vacancies/${created.json.data.id}/dev-answers`,
    {
      transcripts: [
        "I already open the bar alone twice a week",
        "Shadow shifts first, then the checklist",
      ],
    },
  );
});

test.afterAll(async ({ request }) => {
  await cleanup(request);
});

test("sign-in screen, then consent, then the workspace", async ({ page }) => {
  await page.goto("/hr");
  await waitForApp(page);
  await expect(
    page.getByRole("heading", { name: t.hr.login.title }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: t.hr.login.button }),
  ).toBeVisible();
  await shot(page, "hr-01-login");

  await page.getByRole("button", { name: t.hr.login.dev }).click();
  await expect(
    page.getByRole("heading", { name: t.legal.consentTitle }),
  ).toBeVisible();
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: t.legal.accept }).click();

  await expect(
    page.getByRole("heading", { name: t.hr.nav.vacancies }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: new RegExp(VACANCY) }),
  ).toBeVisible();
  await shot(page, "hr-02-vacancies");
});

test("applicants with transcripts and the candidate panel", async ({
  page,
}) => {
  await page.goto("/hr");
  await waitForApp(page);
  await page.getByRole("button", { name: t.hr.login.dev }).click();
  await page.getByRole("link", { name: new RegExp(VACANCY) }).click();
  await expect(page.getByRole("heading", { name: VACANCY })).toBeVisible();

  await page.getByRole("button", { name: /Ivan Petrov/ }).click();
  const panel = page.getByRole("complementary", { name: "Ivan Petrov" });
  await expect(
    panel.getByText("I already open the bar alone twice a week"),
  ).toBeVisible();
  await expect(
    panel.getByText(/2\. How do you train a newcomer\?/),
  ).toBeVisible();
  await shot(page, "hr-03-applicant");

  // Move him into the pipeline from the panel
  const stages = panel.getByRole("group", { name: t.shortlist.stage });
  await stages
    .getByRole("button", { name: t.shortlist.stages.interview })
    .click();
  await expect(
    stages.getByRole("button", { name: t.shortlist.stages.interview }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    panel.getByRole("button", { name: t.hr.removeFromShortlist }),
  ).toBeVisible();

  // Closing the panel brings the list back (on a phone it covers the list)
  await page.keyboard.press("Escape");
  await expect(
    page
      .getByRole("button", { name: /Ivan Petrov/ })
      .getByText(t.shortlist.stages.interview),
  ).toBeVisible();
});

test("edit the vacancy, then the plans page", async ({ page }) => {
  await page.goto("/hr");
  await waitForApp(page);
  await page.getByRole("button", { name: t.hr.login.dev }).click();
  await page.getByRole("link", { name: new RegExp(VACANCY) }).click();
  await page.getByRole("link", { name: t.jobs.edit }).click();
  await expect(
    page.getByRole("heading", { name: t.jobs.editTitle }),
  ).toBeVisible();

  // The form arrives prefilled; change the location and the second question
  await expect(
    page.getByPlaceholder(t.jobs.vacancyTitlePlaceholder),
  ).toHaveValue(VACANCY);
  await expect(
    page.getByPlaceholder(t.interview.questionPlaceholder2),
  ).toHaveValue("How do you train a newcomer?");
  // Something that is no city can still be typed in by hand
  await page.getByPlaceholder(t.jobs.locationPlaceholder, { exact: true }).fill("Kreuzberg");
  await page
    .getByPlaceholder(t.interview.questionPlaceholder2)
    .fill("How do you train a newcomer in a week?");
  await shot(page, "hr-06-edit");
  await page.getByRole("button", { name: t.jobs.save }).click();

  await expect(page.getByRole("heading", { name: VACANCY })).toBeVisible();
  await expect(page.getByText(/Kreuzberg/)).toBeVisible();

  // Plans live inside the workspace too: the sidebar plan name opens them
  // (on a phone the sidebar is icons only, so go straight there)
  if ((page.viewportSize()?.width ?? 0) >= 900) {
    await page
      .getByRole("link", { name: t.plans.tiers.max.name, exact: true })
      .click();
  } else {
    await page.goto("/hr/plans");
  }
  await expect(
    page.getByRole("heading", { name: t.plans.title }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: t.plans.tiers.pro.name }),
  ).toBeVisible();
  await shot(page, "hr-07-plans");
});

test("shortlist board and search", async ({ page }) => {
  await page.goto("/hr/shortlist");
  await waitForApp(page);
  await page.getByRole("button", { name: t.hr.login.dev }).click();
  const column = page.getByRole("region", {
    name: t.shortlist.stages.interview,
  });
  await expect(column.getByText("Ivan Petrov")).toBeVisible();
  await shot(page, "hr-04-shortlist");

  // take him off the board again
  await column.getByRole("button", { name: /Ivan Petrov/ }).click();
  await page
    .getByRole("complementary", { name: "Ivan Petrov" })
    .getByRole("button", { name: t.hr.removeFromShortlist })
    .click();
  await expect(column.getByText("Ivan Petrov")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("complementary")).toHaveCount(0);

  await page.getByRole("link", { name: t.hr.nav.search }).click();
  await page
    .getByPlaceholder(t.hr.searchPlaceholder)
    .fill("React TypeScript frontend");
  await page.getByRole("button", { name: t.hr.find }).click();
  const first = page.getByRole("listitem").getByRole("button").first();
  await expect(first).toBeVisible();
  await first.click();
  await expect(page.getByRole("complementary")).toBeVisible();
  await shot(page, "hr-05-search");

  await page.getByRole("button", { name: t.hr.logout }).click();
  await expect(
    page.getByRole("heading", { name: t.hr.login.title }),
  ).toBeVisible();
});
