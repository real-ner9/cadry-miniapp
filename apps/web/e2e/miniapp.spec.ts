import { test, expect } from "@playwright/test";
import { t, SEED, OTHER_USER, whoAmI, resetDevUser, setDevPlan, ensureShortlist, waitForApp, shot, apiLogin, api, tinyPdf } from "./helpers";

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ request }) => {
  await resetDevUser(request);
  // The flows below need room (vacancies, shortlist); free-plan limits have their own test
  await setDevPlan(request, "max");
});

test("onboarding: consent → video note gate → mini form → home", async ({ page, request }) => {
  await page.goto("/");
  await waitForApp(page);

  // Nothing is collected before the terms are accepted
  await expect(page).toHaveURL(/\/consent$/);
  await expect(page.getByRole("heading", { name: t.legal.consentTitle })).toBeVisible();
  const accept = page.getByRole("button", { name: t.legal.accept });
  await expect(accept).toBeDisabled();
  await shot(page, "00-consent");

  await page.getByRole("link", { name: t.legal.terms }).click();
  await expect(page).toHaveURL(/\/legal\/terms$/);
  await expect(page.getByRole("heading", { level: 1, name: t.legal.terms })).toBeVisible();
  await shot(page, "00b-terms");
  await page.goBack();

  await page.getByRole("checkbox").check();
  await accept.click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole("heading", { name: t.onboarding.videoTitle })).toBeVisible();
  await expect(page.getByRole("button", { name: t.onboarding.openBot })).toBeVisible();
  await shot(page, "01-onboarding-video");

  // Dev shortcut stands in for the bot receiving the video note
  await page.getByRole("button", { name: t.onboarding.devVerify }).click();
  await expect(page.getByRole("heading", { name: t.onboarding.formTitle })).toBeVisible();
  const video = page.locator("video");
  await expect(video).toHaveAttribute("src", /^\/api\/media\/samples\/.*\.mp4$/);
  // the file really streams from the private bucket through the API
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThan(0);
  await expect(page.getByText(t.onboarding.verified)).toBeVisible();

  const name = page.getByPlaceholder(t.edit.namePlaceholder);
  // prefilled with the account's name
  await expect(name).toHaveValue((await whoAmI(request, await apiLogin(request))).name);
  await page.getByPlaceholder(t.edit.jobTitlePlaceholder).fill("Frontend Developer");
  // The location field suggests cities of the world in the interface language
  const city = page.getByPlaceholder(t.edit.locationPlaceholder);
  await city.pressSequentially("банг");
  await page.getByRole("option").filter({ hasText: /^Бангкок\s*Таиланд$/ }).click();
  await expect(city).toHaveValue("Бангкок, Таиланд");
  await page.getByPlaceholder("3").fill("3");
  const skills = page.getByPlaceholder(t.edit.skillPlaceholder);
  await skills.fill("React");
  await skills.press("Enter");
  await skills.fill("TypeScript");
  await skills.press("Enter");
  await expect(page.getByText("React", { exact: true })).toBeVisible();
  await shot(page, "02-onboarding-form");

  await page.getByRole("button", { name: t.onboarding.finish }).click();
  await expect(page).toHaveURL(/\/\?tab=ai|\/$/);
  await expect(page.getByRole("tab", { name: t.search.tabAi })).toBeVisible();
  await shot(page, "03-home-ai");
});

test("AI match: results with score, expand, shortlist bookmark", async ({ page }) => {
  // Every AI search that reaches the server is counted: an answer is asked for once
  let searches = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && new URL(r.url()).pathname === "/api/search") searches++;
  });
  await page.goto("/");
  await waitForApp(page);
  const box = page.getByPlaceholder(t.search.aiPlaceholder);
  await box.fill("senior react typescript");
  await box.press("Enter");

  const row = page.locator("[data-user-id]").first();
  await expect(row).toBeVisible();
  await expect(row.getByText(/% match/)).toBeVisible();
  await row.click();
  await expect(row.getByRole("button", { name: t.common.viewProfile })).toBeVisible();
  await shot(page, "04-ai-results");

  const bookmark = row.getByRole("button", { name: t.shortlist.add });
  if (await bookmark.count()) {
    await bookmark.click();
    await expect(row.getByRole("button", { name: t.shortlist.remove })).toBeVisible();
  } else {
    await expect(row.getByRole("button", { name: t.shortlist.remove })).toBeVisible();
  }

  // The face and the name lead to the profile; the rest of the row only opens the details
  await row.getByRole("link").first().click();
  await expect(page).toHaveURL(/\/user\//);

  // Back from the profile the results are as they were, and nothing was searched again (the bookmark
  // above refreshes the lists, which must not re-run the search either)
  await page.goBack();
  await expect(page.locator("[data-user-id]").first()).toBeVisible();
  await expect(box).toHaveValue("senior react typescript");
  // Closed and opened again: the last search is still there, from the device
  await page.goto("/");
  await waitForApp(page);
  await expect(page.locator("[data-user-id]").first()).toBeVisible();
  await expect(page.getByPlaceholder(t.search.aiPlaceholder)).toHaveValue("senior react typescript");
  expect(searches).toBe(1);
});

test("people tab: keyword search", async ({ page }) => {
  await page.goto("/?tab=people");
  await waitForApp(page);
  await expect(page.locator("[data-user-id]").first()).toBeVisible();
  const input = page.getByPlaceholder(t.search.peoplePlaceholder);
  await input.fill(SEED.searchName);
  await expect(page.getByText(SEED.searchFullName)).toBeVisible();
  await shot(page, "05-people");
  await page.getByText(SEED.searchFullName).click();
  await expect(page).toHaveURL(/\/user\//);
});

test("other user's profile: video intro, telegram button, resume", async ({ page }) => {
  await page.goto(`/user/${SEED.candidateId}`);
  await waitForApp(page);
  await expect(page.getByRole("heading", { name: SEED.candidateName })).toBeVisible();
  await expect(page.locator("video")).toHaveCount(1);
  // contacts are closed: no username in the header, "Message" asks for them
  await expect(page.locator("header").getByText("@")).toHaveCount(0);
  await expect(page.getByRole("button", { name: t.contact.write, exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: new RegExp(`^(${t.shortlist.add}|${t.shortlist.saved})$`) })).toBeVisible();
  await shot(page, "06-profile-other");

  await page.getByRole("link", { name: t.profile.resume }).click();
  await expect(page).toHaveURL(/\/resume$/);
  await expect(page.getByText(SEED.resumeHeading)).toBeVisible();
  await shot(page, "07-resume");
});

test("own profile: edit bio and skills", async ({ page, request }) => {
  await page.goto("/profile");
  await waitForApp(page);
  const me = await whoAmI(request, await apiLogin(request));
  await expect(page.getByRole("heading", { name: me.name })).toBeVisible();
  await expect(page.locator("video")).toHaveCount(1);
  await shot(page, "08-profile-own");

  await page.getByRole("button", { name: t.profile.edit }).click();
  await expect(page).toHaveURL(/\/profile\/edit$/);
  await page.getByPlaceholder(t.edit.bioPlaceholder).fill("Frontend engineer who ships.");
  const skills = page.getByPlaceholder(t.edit.skillPlaceholder);
  await skills.fill("Vite");
  await skills.press("Enter");
  await shot(page, "09-profile-edit");
  await page.getByRole("button", { name: t.common.save }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByText("Frontend engineer who ships.")).toBeVisible();
  await expect(page.getByText("Vite", { exact: true })).toBeVisible();
});

test("resume upload: the PDF is drawn on the resume page", async ({ page }) => {
  await page.goto("/profile/edit");
  await waitForApp(page);
  await page.locator('input[type=file][accept*="pdf"]').setInputFiles({
    name: "cv.pdf",
    mimeType: "application/pdf",
    buffer: tinyPdf("Cadry Playwright QA Resume"),
  });
  await expect(page.getByText(t.edit.currentResume)).toBeVisible();
  await page.goto("/profile");
  await waitForApp(page);
  await page.getByRole("link", { name: t.profile.resume }).click();
  // the resume page draws the PDF itself, not the extracted text
  await expect(page.locator('[data-testid="pdf-pages"] canvas').first()).toBeVisible();
  await shot(page, "09b-resume-own");
});

test("jobs: filter, detail, apply toggle", async ({ page }) => {
  await page.goto("/jobs");
  await waitForApp(page);
  await expect(page.getByRole("heading", { name: "Копирайтер на проект" }).first()).toBeVisible();
  await page.getByRole("button", { name: t.common.filters }).click();
  // Several filters are set in one go and apply on "Show"
  const filters = page.getByRole("dialog");
  await filters.getByRole("button", { name: t.jobs.contract, exact: true }).click();
  await filters.getByRole("button", { name: t.jobs.format.remote, exact: true }).click();
  await filters.getByRole("button", { name: /200\s000/ }).click();
  await shot(page, "10a-jobs-filters");
  await filters.getByRole("button", { name: t.jobs.filter.show, exact: true }).click();
  await expect(filters).toBeHidden();
  // The contract that pays 200 000 ₽ or more stays, the vacancy that is neither a contract nor says its pay goes
  await expect(page.getByRole("heading", { name: "QA-инженер" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Копирайтер на проект" })).toHaveCount(0);
  await expect(page.getByText("2 500 – 3 200 $")).toBeVisible();
  await shot(page, "10-jobs");

  await page.getByRole("button").filter({ hasText: "QA-инженер" }).first().click();
  await expect(page).toHaveURL(/\/vacancy\//);
  // A vacancy is still the jobs tab: the bar keeps it lit
  await expect(page.getByRole("link", { name: t.nav.jobs })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("navigation")).toHaveAttribute("data-lit", "1");
  const apply = page.getByRole("button", { name: t.jobs.apply, exact: true });
  await apply.click();
  await expect(page.getByRole("button", { name: t.jobs.applied })).toBeVisible();
  await shot(page, "11-vacancy-applied");
  await page.getByRole("button", { name: t.jobs.applied }).click();
  await expect(apply).toBeVisible();
});

test("create vacancy → owner actions → applicants list", async ({ page, request }) => {
  await page.goto("/vacancy/new");
  await waitForApp(page);
  await page.getByRole("button", { name: t.draft.manual }).click();
  await page.getByPlaceholder(t.jobs.vacancyTitlePlaceholder).fill("QA Automation Engineer");
  await page.getByPlaceholder(t.jobs.descriptionPlaceholder).fill("Playwright, TypeScript, CI pipelines. Remote-first team.");
  await page.getByRole("button", { name: t.jobs.create }).click();
  await expect(page.getByRole("heading", { name: "QA Automation Engineer" })).toBeVisible();
  await expect(page).not.toHaveURL(/\/vacancy\/new$/);
  await expect(page.getByRole("button", { name: new RegExp(t.jobs.applicants) })).toBeVisible();
  await shot(page, "12-vacancy-own");

  // Applicants of a seeded vacancy with real applications
  await page.goto(`/?tab=people&vacancy=${SEED.vacancyId}`);
  await waitForApp(page);
  await expect(page.locator("[data-user-id]").first()).toBeVisible();
  await expect(page.getByText(SEED.candidateName)).toBeVisible();
  await shot(page, "13-applicants");

  // cleanup the vacancy we created
  const token = await apiLogin(request);
  const list = await api(request, token, "get", `/vacancies?userId=${(await whoAmI(request, token)).id}`);
  const mine = (list.json.data as { id: string; title: string }[]).find((v) => v.title === "QA Automation Engineer");
  if (mine) expect((await api(request, token, "delete", `/vacancies/${mine.id}`)).status).toBe(200);
});

test("interview: questions on a vacancy, answers by video note, owner reads transcripts", async ({ page, request }) => {
  // Handing over to the bot chat would leave the app for t.me; the bot side is covered by the API tests
  await page.addInitScript(() => {
    window.open = () => null;
  });
  await page.route(/^https:\/\/(t|telegram)\.me\//, (route) => route.abort());
  const dev = await apiLogin(request);
  const devId = (await whoAmI(request, dev)).id;
  const ivan = await apiLogin(request, OTHER_USER);
  const ivanId = (await api(request, ivan, "get", "/auth/me")).json.data.id as string;
  // A failed earlier run may have left vacancies behind (Ivan is on Free: one vacancy)
  const cleanup = async () => {
    for (const [token, userId, title] of [
      [dev, devId, "Barista, morning shifts"],
      [ivan, ivanId, "Night courier"],
    ] as const) {
      const list = (await api(request, token, "get", `/vacancies?userId=${userId}`)).json.data as { id: string; title: string }[];
      for (const v of list.filter((v) => v.title === title)) await api(request, token, "delete", `/vacancies/${v.id}`);
    }
  };
  await cleanup();
  await api(request, ivan, "post", "/onboarding/dev-reset");
  await api(request, ivan, "post", "/onboarding/dev-verify");
  await api(request, ivan, "post", "/onboarding/complete", { name: "Ivan Petrov", title: "Barista" });

  // Owner side: the dev account posts a vacancy with questions
  await page.goto("/vacancy/new");
  await waitForApp(page);
  await page.getByRole("button", { name: t.draft.manual }).click();
  await page.getByPlaceholder(t.jobs.vacancyTitlePlaceholder).fill("Barista, morning shifts");
  await page.getByPlaceholder(t.jobs.descriptionPlaceholder).fill("Specialty coffee bar in the center, shifts from 7am.");
  await page.getByPlaceholder(t.interview.questionPlaceholder1).fill("Why coffee?");
  await page.getByPlaceholder(t.interview.questionPlaceholder2).fill("How do you handle a rush hour?");
  await shot(page, "23-vacancy-questions");
  await page.getByRole("button", { name: t.jobs.create }).click();
  // "/vacancy/new" itself matches a bare id pattern: wait until we've left it
  await page.waitForURL((url) => /^\/vacancy\/[a-z0-9]+$/.test(url.pathname) && !url.pathname.endsWith("/new"));
  const ownVacancy = new URL(page.url()).pathname.split("/").pop()!;
  await expect(page.getByText("How do you handle a rush hour?")).toBeVisible();

  // Ivan answers both questions (as if in the bot chat)
  const applied = await api(request, ivan, "post", `/vacancies/${ownVacancy}/apply`);
  expect(applied.status, JSON.stringify(applied.json)).toBe(200);
  expect(applied.json.data.interview.questions).toBe(2);
  expect(
    (await api(request, ivan, "post", `/vacancies/${ownVacancy}/dev-answers`, { transcripts: ["I worked two years at a roastery", "Queue first, then milk"] }))
      .status,
  ).toBe(200);

  await page.goto(`/?tab=people&vacancy=${ownVacancy}`);
  await waitForApp(page);
  await page.getByText("Ivan Petrov").click();
  await expect(page).toHaveURL(new RegExp(`/vacancy/${ownVacancy}/applicant/`));
  await expect(page.getByText("I worked two years at a roastery")).toBeVisible();
  await expect(page.getByText("2. How do you handle a rush hour?")).toBeVisible();
  await expect(page.locator("video")).toHaveCount(2);
  await shot(page, "24-applicant-answers");

  // Candidate side: Ivan's vacancy with a question, the dev account applies
  const created = await api(request, ivan, "post", "/vacancies", {
    title: "Night courier",
    description: "Evening deliveries by bike",
    questions: ["Do you have a bike?"],
  });
  const ivanVacancy = created.json.data.id as string;
  await page.goto(`/vacancy/${ivanVacancy}`);
  await waitForApp(page);
  await expect(page.getByText(t.interview.vacancyQuestions)).toBeVisible();
  await page.getByRole("button", { name: t.interview.apply }).click();
  await expect(page.getByRole("button", { name: t.interview.continue })).toBeVisible();
  await expect(page.getByRole("button", { name: t.interview.cancel })).toBeVisible();
  await shot(page, "25-interview-open");

  await api(request, dev, "post", `/vacancies/${ivanVacancy}/dev-answers`, { transcripts: ["Yes, a road bike"] });
  await page.reload();
  await waitForApp(page);
  await expect(page.getByRole("button", { name: t.jobs.applied })).toBeVisible();

  await cleanup();
});

test("swipes walk the tab bar's screens, the home tabs included", async ({ page }) => {
  // A move is over when the pager has come to rest
  const settled = () => expect(page.locator("[data-tab-pager][data-moving]")).toHaveCount(0);
  // A finger dragged across the middle of the screen, or from a given element; waits for the slide to finish
  // (a real touch lands on whatever is under the finger, so that is where the events go)
  const swipe = async (dx: number, selector?: string) => {
    await page.evaluate(
      async ([dx, selector]) => {
        const y = 300;
        const from = (dx as number) < 0 ? 280 : 40;
        const target = selector ? document.querySelector(selector as string)! : document.elementFromPoint(from, y)!;
        const touch = (x: number) => new Touch({ identifier: 1, target, clientX: x, clientY: y });
        const fire = (type: string, x: number, down = true) =>
          target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: down ? [touch(x)] : [], changedTouches: [touch(x)] }));
        fire("touchstart", from);
        for (let step = 1; step <= 5; step++) {
          fire("touchmove", from + ((dx as number) * step) / 5);
          await new Promise((r) => requestAnimationFrame(r));
        }
        fire("touchend", from + (dx as number), false);
      },
      [dx, selector] as const,
    );
    // The screen is a plain block again once the slide is over
    await settled();
  };
  const activeTab = (name: string) => page.locator('button[aria-current="true"]', { hasText: name });

  await page.goto("/");
  await waitForApp(page);
  await expect(activeTab(t.search.tabAi)).toBeVisible();
  // Nothing before the first screen
  await swipe(200);
  await expect(activeTab(t.search.tabAi)).toBeVisible();
  await swipe(-200);
  await expect(activeTab(t.search.tabPeople)).toBeVisible();
  await swipe(-200);
  await expect(page).toHaveURL(/\/jobs$/);
  await swipe(-200);
  await expect(page).toHaveURL(/\/shortlist$/);
  await swipe(-200);
  await expect(page).toHaveURL(/\/profile$/);
  // Nothing after the last one
  await swipe(-200);
  await expect(page).toHaveURL(/\/profile$/);
  await swipe(200);
  await swipe(200);
  await expect(page).toHaveURL(/\/jobs$/);
  // A drag that starts in a text field is the caret's, not a swipe
  await page.locator("[data-pane][data-active] textarea").waitFor();
  await swipe(200, "[data-pane][data-active] textarea");
  await expect(page).toHaveURL(/\/jobs$/);
  await swipe(200);
  await expect(page).toHaveURL(/\/(\?.*)?$/);
  await expect(activeTab(t.search.tabPeople)).toBeVisible();
  // A short drag is not enough: the screen springs back
  await swipe(-25);
  await expect(activeTab(t.search.tabPeople)).toBeVisible();

  // Swipes in quick succession, each begun while the screen is still flying: every one counts, none is
  // undone when the address catches up. Frames are counted alongside: the pager must not drop any
  const rapid = await page.evaluate(async () => {
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    const root = document.querySelector("[data-tab-pager]")!;
    const flick = async (dir: 1 | -1) => {
      const from = dir < 0 ? 300 : 20;
      const target = document.elementFromPoint(from, 300)!;
      const touch = (x: number) => new Touch({ identifier: 1, target, clientX: x, clientY: 300 });
      const fire = (type: string, x: number, down = true) =>
        target.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: down ? [touch(x)] : [], changedTouches: [touch(x)] }));
      fire("touchstart", from);
      for (let i = 1; i <= 5; i++) {
        fire("touchmove", from + dir * 28 * i);
        await frame();
      }
      fire("touchend", from + dir * 140, false);
    };
    const rest = async () => {
      for (let i = 0; i < 200 && root.hasAttribute("data-moving"); i++) await wait(20);
      await wait(100);
      return `${location.pathname} ${document.querySelector<HTMLElement>("[data-pane][data-active]")!.dataset.pane}`;
    };
    const frames: number[] = [];
    let last = performance.now();
    let counting = true;
    const count = (now: number) => {
      frames.push(now - last);
      last = now;
      if (counting) requestAnimationFrame(count);
    };
    requestAnimationFrame(count);

    const seen: string[] = [];
    // people → jobs → favourites → profile, without a pause
    await flick(-1);
    await wait(70);
    await flick(-1);
    await wait(70);
    await flick(-1);
    seen.push(await rest());
    // back one and forward again straight away
    await flick(1);
    await wait(50);
    await flick(-1);
    seen.push(await rest());
    // forward... there is nothing, then two back in a row
    await flick(1);
    await wait(90);
    await flick(1);
    seen.push(await rest());
    // one swipe, a pause long enough for the address to change, and back
    await flick(-1);
    await wait(450);
    await flick(1);
    seen.push(await rest());
    // From jobs two swipes back in a row: the first lands on the home screen, the second, made while it is
    // still landing, already belongs to the home screen's own tabs (people search → AI match)
    await flick(1);
    await wait(70);
    await flick(1);
    await wait(700);
    seen.push(`${await rest()} ${[...document.querySelectorAll('[role="tab"]')].findIndex((tab) => tab.getAttribute("aria-current") === "true")}`);
    // And forward twice: the home tabs are out of tabs after the first, so the second goes on to jobs
    await flick(-1);
    await wait(70);
    await flick(-1);
    seen.push(await rest());
    counting = false;
    frames.shift();
    return { seen, slow: frames.filter((f) => f > 34).length, frames: frames.length };
  });
  expect(rapid.seen).toEqual(["/profile profile", "/profile profile", "/jobs jobs", "/jobs jobs", "/ home 0", "/jobs jobs"]);
  expect(rapid.frames).toBeGreaterThan(60);
  // A frame of 34 ms is two missed in a row at 60 a second
  expect(rapid.slow).toBeLessThanOrEqual(2);
  await swipe(200);
  await expect(activeTab(t.search.tabPeople)).toBeVisible();

  // The tab bar: press, drag along it and let go on another item
  const bar = page.getByRole("navigation");
  const box = (await bar.boundingBox())!;
  const item = (i: number) => box.x + (box.width * (i + 0.5)) / 4;
  await page.mouse.move(item(0), box.y + 24);
  await page.mouse.down();
  await page.mouse.move(item(1), box.y + 24, { steps: 4 });
  await page.mouse.move(item(2), box.y + 24, { steps: 4 });
  await shot(page, "24-tabbar-drag");
  await page.mouse.up();
  await expect(page).toHaveURL(/\/shortlist$/);
  // A plain tap on an item
  await page.getByRole("link", { name: t.nav.profile }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await settled();

  // Inside a page the swipe is left to the phone
  await page.goto("/profile/settings");
  await waitForApp(page);
  await swipe(-200, "main");
  await expect(page).toHaveURL(/\/settings$/);
});

test("shortlist: a plain list, write about a vacancy, removal", async ({ page, request }) => {
  await ensureShortlist(request, 2);
  await page.goto("/shortlist");
  await waitForApp(page);
  await expect(page.locator("header").getByText(t.shortlist.title)).toBeVisible();
  // no stages to manage: people, a message button and the bookmark
  await expect(page.locator("select")).toHaveCount(0);
  const bookmarks = page.getByRole("button", { name: t.shortlist.remove });
  await expect(bookmarks.first()).toBeVisible();
  const before = await bookmarks.count();
  await shot(page, "14-shortlist");
    await page.getByRole("button", { name: t.shortlist.write }).first().click();
  // their usernames are hidden, so writing starts with a contact request
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByRole("button", { name: t.contact.send })).toBeVisible();
  await shot(page, "14-shortlist-write");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  // taking the bookmark off keeps the person on the page, so a slip is undone with one more tap
  await bookmarks.first().click();
  await expect(bookmarks).toHaveCount(before - 1);
  const undo = page.getByRole("button", { name: t.shortlist.add });
  await expect(undo).toHaveCount(1);
  await undo.click();
  await expect(bookmarks).toHaveCount(before);
  // gone for real only after leaving the page
  await bookmarks.first().click();
  await expect(bookmarks).toHaveCount(before - 1);
  await page.reload();
  await waitForApp(page);
  await expect(page.getByRole("button", { name: t.shortlist.add })).toHaveCount(0);
});

test("contacts: a request to a stranger waits; an applicant's contacts open at once", async ({ page, request }) => {
  // a stranger: the request is sent and the button waits for their answer
  const token = await apiLogin(request);
  const people = (await api(request, token, "get", `/search/people?q=${encodeURIComponent(SEED.strangerName)}`)).json.data.users as { id: string }[];
  await page.goto(`/user/${people[0].id}`);
  await waitForApp(page);
  await page.getByRole("button", { name: t.contact.write, exact: true }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByPlaceholder(t.contact.placeholder).fill("Привет! Ищем фронтендера в финтех.");
  await shot(page, "15-contact-request");
  await sheet.getByRole("button", { name: t.contact.send }).click();
  await expect(sheet.getByText(t.contact.sentTitle)).toBeVisible();
  await sheet.getByRole("button", { name: t.contact.ok }).click();
  await expect(page.getByRole("button", { name: t.contact.sentButton })).toBeDisabled();
  await expect(page.locator("header").getByText("@")).toHaveCount(0);

  // it is in "Requests", with nothing that leads to their Telegram
  await page.goto("/requests");
  await waitForApp(page);
  await expect(page.getByText(SEED.strangerName)).toBeVisible();
  await expect(page.getByText(t.requests.waiting)).toBeVisible();
  await shot(page, "15-requests");

  // someone who applied to my vacancy has already asked: the first message opens contacts
  await page.goto(`/user/${SEED.candidateId}`);
  await waitForApp(page);
  await page.getByRole("button", { name: t.contact.write, exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: t.contact.send }).click();
  await expect(page.getByRole("button", { name: new RegExp(t.profile.writeInTelegram) })).toBeVisible();
  await expect(page.locator("header").getByText(/^@/)).toBeVisible();
});

test("report: a profile complaint goes through", async ({ page }) => {
  await page.goto(`/user/${SEED.candidateId}`);
  await waitForApp(page);
  await page.getByRole("button", { name: t.report.profile }).click();
  const dialog = page.getByRole("dialog");
  const send = dialog.getByRole("button", { name: t.report.send });
  await expect(send).toBeDisabled();
  await dialog.getByText(t.report.reasons.fake).click();
  await dialog.getByPlaceholder(t.report.comment).fill("e2e check");
  await shot(page, "20-report");
  await send.click();
  await expect(dialog.getByRole("heading", { name: t.report.sentTitle })).toBeVisible();
  await dialog.getByRole("button", { name: t.common.close }).click();
  await expect(dialog).toHaveCount(0);
});

test("settings: documents and the delete-account confirmation", async ({ page }) => {
  await page.goto("/profile/settings");
  await waitForApp(page);
  await page.getByRole("button", { name: t.legal.privacy }).click();
  await expect(page).toHaveURL(/\/legal\/privacy$/);
  await expect(page.getByRole("heading", { level: 1, name: t.legal.privacy })).toBeVisible();
  await expect(page.locator("nav")).toHaveCount(0);
  await shot(page, "21-privacy");
  await page.goBack();

  await page.getByRole("button", { name: t.account.delete }).click();
  await expect(page.getByText(t.account.deleteTitle)).toBeVisible();
  await shot(page, "22-delete-confirm");
  await page.getByRole("button", { name: t.common.cancel }).click();
  await expect(page.getByText(t.account.deleteTitle)).toHaveCount(0);
  // still signed in and on settings
  await expect(page.locator("header").getByText(t.settings.title)).toBeVisible();
});

test("settings: switch language to English and back", async ({ page }) => {
  await page.goto("/profile/settings");
  await waitForApp(page);
  await expect(page.locator("header").getByText(t.settings.title)).toBeVisible();
  await page.locator("select").first().selectOption("en");
  await expect(page.getByText("Language")).toBeVisible();
  await shot(page, "15-settings-en");
  await page.locator("select").first().selectOption("ru");
  await expect(page.getByText(t.settings.language)).toBeVisible();
});

test("plans: a reached limit opens the plans sheet over the page, upgrade from there", async ({ page, request }) => {
  await setDevPlan(request, "free");
  await page.goto("/vacancy/new");
  await waitForApp(page);
  await page.getByRole("button", { name: t.draft.manual }).click();
  await page.getByPlaceholder(t.jobs.vacancyTitlePlaceholder).fill("Over the free limit");
  await page.getByPlaceholder(t.jobs.descriptionPlaceholder).fill("Free plan allows a single vacancy.");
  await page.getByRole("button", { name: t.jobs.create }).click();
  // The plans rise as a sheet; the form underneath keeps what was typed
  const plans = page.getByRole("dialog", { name: t.plans.title });
  await expect(plans).toBeVisible();
  await expect(page).toHaveURL(/\/vacancy\/new$/);
  await expect(plans.getByText(t.upgrade.limit)).toBeVisible();
  await expect(plans.locator("[data-plan]")).toHaveCount(3);
  await expect(plans.locator('[data-plan="free"]').getByText(t.plans.current)).toBeVisible();
  await shot(page, "16-plans-free");

  await plans.locator('[data-plan="pro"]').getByRole("button", { name: t.plans.devActivate }).click();
  await expect(plans.getByText(/Pro подключён/)).toBeVisible();
  await expect(plans.locator('[data-plan="pro"]').getByText(t.plans.current)).toBeVisible();
  // Closed, the form is still there with its text
  await plans.getByRole("button", { name: "Close" }).click();
  await expect(plans).toHaveCount(0);
  await expect(page.getByPlaceholder(t.jobs.vacancyTitlePlaceholder)).toHaveValue("Over the free limit");

  await page.goto("/profile/settings");
  await waitForApp(page);
  await expect(page.getByRole("button", { name: new RegExp(`${t.settings.plan}.*Pro`) })).toBeVisible();
  await shot(page, "17-settings-plan");
});

test("pro: locked Max features point to plans, saved searches list", async ({ page, request }) => {
  await setDevPlan(request, "pro");
  const token = await apiLogin(request);
  const created = await api(request, token, "post", "/saved-searches", { query: "Senior Go developer" });
  expect(created.status).toBe(201);

  await page.goto("/saved-searches");
  await waitForApp(page);
  await expect(page.getByText("Senior Go developer")).toBeVisible();
  await shot(page, "18-saved-searches");
  await page.getByRole("button", { name: t.savedSearches.remove }).first().click();
  await expect(page.getByText(t.savedSearches.empty)).toBeVisible();

  await page.goto(`/user/${SEED.candidateId}`);
  await waitForApp(page);
  await page.getByRole("button", { name: t.ai.analyze }).click();
  await expect(page.getByRole("dialog", { name: t.plans.title })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/user/${SEED.candidateId}$`));
});

test("max: analysis, compare and profile review pages", async ({ page, request }) => {
  await setDevPlan(request, "max");

  await page.goto(`/user/${SEED.candidateId}`);
  await waitForApp(page);
  await page.getByRole("button", { name: t.ai.analyze }).click();
  await expect(page).toHaveURL(/\/analysis$/);
  // Claude is off for test runs: the page shows its retry state instead of hanging
  await expect(page.getByText(t.ai.error)).toBeVisible();
  await expect(page.getByRole("button", { name: t.common.retry })).toBeVisible();

  // comparing is about one search: pick two of its results, the request goes along as the role
  await page.goto("/");
  await waitForApp(page);
  await page.getByPlaceholder(t.search.aiPlaceholder).fill("React");
  await page.getByRole("button", { name: t.search.find }).click();
  await page.getByRole("button", { name: t.compare.start }).click();
  await expect(page.getByText(t.compare.pick)).toBeVisible();
  const people = page.locator("button[aria-pressed]");
  await people.nth(0).click();
  await people.nth(1).click();
  await shot(page, "19-search-compare");
  await page.getByRole("button", { name: /Сравнить \(2\)/ }).click();
  await expect(page).toHaveURL(/\/compare\?ids=.+&q=React/);
  await expect(page.getByText(t.ai.error)).toBeVisible();

  await page.goto("/profile");
  await waitForApp(page);
  await expect(page.getByText(t.review.cta)).toBeVisible();
  await shot(page, "20-profile-insights");
  await page.getByText(t.review.cta).click();
  await expect(page).toHaveURL(/\/profile\/review$/);
  await expect(page.getByText(t.ai.error)).toBeVisible();

  await page.goto("/vacancy/new");
  await waitForApp(page);
  // posting a vacancy is a dialog: the assistant greets and waits for a message or a file
  await expect(page.getByText(t.vchat.hello)).toBeVisible();
  await expect(page.getByPlaceholder(t.vchat.placeholder)).toBeVisible();
  await page.getByPlaceholder(t.vchat.placeholder).fill("Senior Go developer, remote");
  await page.getByRole("button", { name: t.vchat.send }).click();
  // AI is off for test runs: it says so, and what was typed lands in the form to finish by hand
  await expect(page.getByText(t.vchat.failed)).toBeVisible();
  await shot(page, "21-vacancy-chat");
  await page.getByRole("button", { name: t.draft.manual }).click();
  await expect(page.getByPlaceholder(t.jobs.descriptionPlaceholder)).toHaveValue("Senior Go developer, remote");

  // A job description file works the same way: its text is read on the server
  await page.goto("/vacancy/new");
  await waitForApp(page);
  await page.getByTestId("vacancy-file").setInputFiles({
    name: "job.pdf",
    mimeType: "application/pdf",
    buffer: tinyPdf("Cadry QA vacancy from a file"),
  });
  await expect(page.getByText("job.pdf")).toBeVisible();
  await expect(page.getByText(t.vchat.failed)).toBeVisible();
  await page.getByRole("button", { name: t.draft.manual }).click();
  await expect(page.getByPlaceholder(t.jobs.descriptionPlaceholder)).toHaveValue(/Cadry QA vacancy from a file/);
});
