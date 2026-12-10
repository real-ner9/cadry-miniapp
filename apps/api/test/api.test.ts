import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import { LEGAL_VERSION, PLANS, PLAN_LIMITS } from "@cadry/types";

/**
 * Integration tests against the running dev API (npm run dev) with
 * ALLOW_UNSIGNED_INIT_DATA=true. They use two throwaway Telegram ids (900001,
 * 900002) so the seeded accounts stay untouched, and clean up what they create.
 */
const API = process.env.API_URL ?? "http://localhost:3003";
// The dev account from .env (DEV_TELEGRAM_*): owns the seeded vacancies
const DEV = {
  id: Number(process.env.DEV_TELEGRAM_ID) || 1,
  first_name: process.env.DEV_TELEGRAM_NAME || "Dev",
  username: (process.env.DEV_TELEGRAM_USERNAME || "dev_user").replace(/^@/, ""),
  language_code: "ru",
};
const ANN = {
  id: 900001,
  first_name: "Ann",
  last_name: "Tester",
  username: "ann_test",
  language_code: "ru",
};
const BOB = {
  id: 900002,
  first_name: "Bob",
  username: "bob_test",
  language_code: "de",
};
const DEE = {
  id: 900005,
  first_name: "Dee",
  username: "dee_test",
  language_code: "en",
};
const CANDIDATE_ID = "a1b2c3d4-e5f6-4a5b-8c9d-0e1f2a3b4c5d";

type Json = { success: boolean; data?: any; error?: string };

function initData(user: object) {
  return new URLSearchParams([
    ["user", JSON.stringify(user)],
    ["auth_date", String(Math.floor(Date.now() / 1000))],
    ["hash", "dev"],
  ]).toString();
}

async function call(
  method: string,
  path: string,
  body?: unknown,
  token?: string,
): Promise<{ status: number; json: Json }> {
  const res = await fetch(`${API}/api${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      // Dev API skips Claude for test traffic: keyword ranking, no cost, deterministic
      "X-Cadry-No-AI": "1",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: res.status,
    json: (await res.json().catch(() => ({ success: false }))) as Json,
  };
}

async function login(user: object) {
  const r = await call("POST", "/auth/telegram", { initData: initData(user) });
  expect(r.status).toBe(200);
  return { token: r.json.data.token as string, user: r.json.data.user };
}

let ann: { token: string; user: any };
let bob: { token: string; user: any };
let dev: { token: string; user: any };
const createdVacancies: string[] = [];

beforeAll(async () => {
  const health = await fetch(`${API}/health`).catch(() => null);
  if (!health?.ok)
    throw new Error(`API not reachable at ${API} — start it with npm run dev`);
  ann = await login(ANN);
  bob = await login(BOB);
  dev = await login(DEV);
  // Re-runs reuse the same throwaway accounts — start every run from "just signed up"
  await call("POST", "/onboarding/dev-reset", undefined, ann.token);
  await call("POST", "/onboarding/dev-reset", undefined, bob.token);
});

afterAll(async () => {
  for (const id of createdVacancies)
    await call("DELETE", `/vacancies/${id}`, undefined, ann.token);
  await call("DELETE", `/shortlist/${CANDIDATE_ID}`, undefined, ann.token);
  // the throwaway accounts go too, so they don't linger in the dev lists
  await call("DELETE", "/me", undefined, ann.token);
  await call("DELETE", "/me", undefined, bob.token);
});

describe("public", () => {
  it("tells the landing page where the bot is, without signing in", async () => {
    const r = await call("GET", "/public/config");
    expect(r.status).toBe(200);
    expect(r.json.data.botUrl === null || /^https:\/\/t\.me\/\w+$/.test(r.json.data.botUrl)).toBe(true);
  });
});

describe("auth", () => {
  it("rejects empty or user-less initData", async () => {
    expect(
      (await call("POST", "/auth/telegram", { initData: "" })).status,
    ).toBe(400);
    expect(
      (await call("POST", "/auth/telegram", { initData: "auth_date=1&hash=x" }))
        .status,
    ).toBe(400);
  });

  it("creates the account from Telegram fields and detects language", async () => {
    expect(ann.user).toMatchObject({
      telegramId: "900001",
      tgUsername: "ann_test",
      tgFirstName: "Ann",
      language: "ru",
    });
    const fresh = await call("GET", "/auth/me", undefined, ann.token);
    expect(fresh.json.data).toMatchObject({
      onboarded: false,
      verifiedAt: null,
    });
    expect(bob.user.language).toBe("en");
  });

  it("requires a token for protected routes", async () => {
    expect((await call("GET", "/auth/me")).status).toBe(401);
    expect((await call("GET", "/auth/me", undefined, "nope")).status).toBe(401);
    expect(
      (await call("GET", "/auth/me", undefined, ann.token)).json.data.id,
    ).toBe(ann.user.id);
  });
});

describe("onboarding", () => {
  it("blocks completion until the video note arrived", async () => {
    await call("POST", "/onboarding/dev-reset", undefined, ann.token);
    const r = await call(
      "POST",
      "/onboarding/complete",
      { name: "Ann", title: "QA" },
      ann.token,
    );
    expect(r.status).toBe(400);
    expect(r.json.error).toBe("video_note_required");
  });

  it("requires name and title, then marks the user onboarded", async () => {
    const v = await call(
      "POST",
      "/onboarding/dev-verify",
      undefined,
      ann.token,
    );
    expect(v.json.data.verifiedAt).toBeTruthy();
    expect(v.json.data.videoNoteUrl).toMatch(/^\/api\/media\//);

    const bad = await call(
      "POST",
      "/onboarding/complete",
      { name: "", title: "QA" },
      ann.token,
    );
    expect(bad.json.error).toBe("profile_incomplete");

    const ok = await call(
      "POST",
      "/onboarding/complete",
      {
        name: "Ann",
        title: "QA Engineer",
        skills: ["Playwright", "playwright", "TypeScript"],
        experience: 4,
      },
      ann.token,
    );
    expect(ok.status).toBe(200);
    expect(ok.json.data).toMatchObject({
      onboarded: true,
      title: "QA Engineer",
      skills: ["Playwright", "TypeScript"],
      experience: 4,
    });
  });

  it("hidden from the public before onboarding completes", async () => {
    const people = await call(
      "GET",
      "/search/people?q=bob_test",
      undefined,
      ann.token,
    );
    expect(people.json.data.users.map((u: any) => u.tgUsername)).not.toContain(
      "bob_test",
    );
  });
});

describe("profiles & privacy", () => {
  it("shows email only to the owner", async () => {
    const own = await call("GET", "/me/profile", undefined, ann.token);
    expect("email" in own.json.data).toBe(true);
    const other = await call(
      "GET",
      `/users/${ann.user.id}`,
      undefined,
      bob.token,
    );
    expect("email" in other.json.data).toBe(false);
    // nothing that opens a Telegram chat goes out to other people
    expect(other.json.data.telegramId).toBe("");
    expect(other.json.data.tgUsername).toBeNull();
  });

  it("whitelists profile updates and stores a manual language override", async () => {
    const r = await call(
      "PUT",
      "/me/profile",
      { bio: "  ships  ", onboarded: false, language: "en" },
      ann.token,
    );
    expect(r.json.data).toMatchObject({
      bio: "ships",
      onboarded: true,
      language: "en",
    });
    // re-login with language_code=ru must keep the manual override
    const again = await login(ANN);
    expect(again.user.language).toBe("en");
    await call("PUT", "/me/profile", { language: "ru" }, ann.token);
  });
});

describe("search", () => {
  it("AI match returns scored results, never the viewer, with shortlist state", async () => {
    const r = await call(
      "POST",
      "/search",
      { query: "senior react typescript" },
      ann.token,
    );
    expect(r.status).toBe(200);
    const results = r.json.data.results as any[];
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].score).toBeGreaterThanOrEqual(
      results[results.length - 1].score,
    );
    expect(results.some((x) => x.userId === ann.user.id)).toBe(false);
    expect(results[0].user).toHaveProperty("shortlist");
    expect("email" in results[0].user).toBe(false);
  });

  it("vacancy-scoped AI match folds the vacancy text into the query", async () => {
    const r = await call(
      "POST",
      "/search",
      { query: "", vacancyId: "dev-vacancy-004" },
      ann.token,
    );
    expect(r.json.data.query).toContain("DevOps");
  });

  it("people search matches name, username, title and skills", async () => {
    const byName = await call(
      "GET",
      `/search/people?q=${encodeURIComponent("Камила")}`,
    );
    expect(byName.json.data.users[0].name).toBe("Камила Юсупова");
    const bySkill = await call("GET", "/search/people?q=Kubernetes");
    expect(bySkill.json.data.total).toBeGreaterThan(0);
  });

  it("suggests cities in Russian and English; a city filter reads both spellings", async () => {
    const cities = async (q: string) =>
      (await call("GET", `/geo/cities?q=${encodeURIComponent(q)}`)).json.data
        .cities as { name: string; nameRu: string; country: string }[];
    expect((await cities("моск"))[0]).toEqual({ name: "Moscow", nameRu: "Москва", country: "RU" });
    expect((await cities("berl"))[0].name).toBe("Berlin");
    expect((await cities("петербург"))[0].nameRu).toBe("Санкт-Петербург");
    expect(await cities("")).toEqual([]);
    // The seeded vacancy says "Москва"
    const r = await call("GET", "/search/vacancies?location=Moscow");
    expect(r.json.data.vacancies.map((v: any) => v.location)).toContain("Москва");
  });

  it("only an admin may put their own account on a plan", async () => {
    // Nobody else: not even told that such a thing exists on their account
    expect(ann.user.isAdmin).toBeUndefined();
    expect(
      (await call("POST", "/admin/plan", { plan: "max" }, ann.token)).status,
    ).toBe(403);
    expect((await call("GET", "/billing", undefined, ann.token)).json.data.plan).toBe("free");

    // The dev account is an admin when ADMIN_TELEGRAM_IDS names it (apps/api/.env)
    const me = (await call("GET", "/auth/me", undefined, dev.token)).json.data;
    const plan = async () =>
      (await call("GET", "/billing", undefined, dev.token)).json.data.plan;
    const before = await plan();
    // Any plan costs an admin one Star, and only an admin is told so
    const adminPrice = (await call("GET", "/billing", undefined, dev.token)).json.data.adminPriceStars;
    expect(adminPrice).toBe(me.isAdmin ? 1 : undefined);
    expect(
      (await call("GET", "/billing", undefined, ann.token)).json.data.adminPriceStars,
    ).toBeUndefined();
    if (!me.isAdmin) {
      expect(
        (await call("POST", "/admin/plan", { plan: "max" }, dev.token)).status,
      ).toBe(403);
      return;
    }
    try {
      expect(
        (await call("POST", "/admin/plan", { plan: "nonsense" }, dev.token)).status,
      ).toBe(400);
      for (const next of ["max", "pro", "free"]) {
        expect(
          (await call("POST", "/admin/plan", { plan: next }, dev.token)).json.data,
        ).toEqual({ plan: next });
        expect(await plan()).toBe(next);
      }
    } finally {
      await call("POST", "/admin/plan", { plan: before }, dev.token);
    }
    expect(await plan()).toBe(before);
  });

  it("vacancy search filters by type and keyword", async () => {
    const r = await call("GET", "/search/vacancies?q=node&type=contract");
    expect(r.json.data.vacancies.every((v: any) => v.type === "contract")).toBe(
      true,
    );
    expect(
      r.json.data.vacancies.some((v: any) =>
        /node/i.test(v.title + v.description),
      ),
    ).toBe(true);
  });

  it("matching vacancies skip the viewer's own", async () => {
    const r = await call("GET", "/vacancies/matching", undefined, dev.token);
    expect(r.status).toBe(200);
    expect(r.json.data.vacancies.length).toBeLessThanOrEqual(10);
    for (const v of r.json.data.vacancies) {
      expect(v.userId).not.toBe(dev.user.id);
      expect(v.author.id).toBeTruthy();
    }
  });
});

describe("shortlist", () => {
  it("upserts with a stage and note, is visible on the candidate, then removes", async () => {
    const add = await call(
      "PUT",
      `/shortlist/${CANDIDATE_ID}`,
      { note: "strong" },
      ann.token,
    );
    expect(add.json.data).toMatchObject({
      candidateId: CANDIDATE_ID,
      stage: "new",
      note: "strong",
    });

    const stage = await call(
      "PUT",
      `/shortlist/${CANDIDATE_ID}`,
      { stage: "interview" },
      ann.token,
    );
    expect(stage.json.data.stage).toBe("interview");
    expect(stage.json.data.note).toBe("strong");

    const profile = await call(
      "GET",
      `/users/${CANDIDATE_ID}`,
      undefined,
      ann.token,
    );
    expect(profile.json.data.shortlist).toEqual({ stage: "interview" });
    const otherView = await call(
      "GET",
      `/users/${CANDIDATE_ID}`,
      undefined,
      bob.token,
    );
    expect(otherView.json.data.shortlist).toBeNull();

    const list = await call(
      "GET",
      "/shortlist?stage=interview",
      undefined,
      ann.token,
    );
    expect(list.json.data.map((e: any) => e.candidateId)).toContain(CANDIDATE_ID);

    expect(
      (await call("DELETE", `/shortlist/${CANDIDATE_ID}`, undefined, ann.token))
        .status,
    ).toBe(200);
    expect(
      (await call("GET", "/shortlist", undefined, ann.token)).json.data,
    ).toHaveLength(0);
  });

  it("rejects self, unknown users and invalid stages", async () => {
    expect(
      (await call("PUT", `/shortlist/${ann.user.id}`, {}, ann.token)).status,
    ).toBe(400);
    expect(
      (await call("PUT", `/shortlist/does-not-exist`, {}, ann.token)).status,
    ).toBe(404);
    expect(
      (
        await call(
          "PUT",
          `/shortlist/${CANDIDATE_ID}`,
          { stage: "hired" },
          ann.token,
        )
      ).status,
    ).toBe(400);
  });
});

describe("vacancies & applications", () => {
  it("vacancy search filters by format, level and pay, and reads slang", async () => {
    const list = async (query: string) =>
      (await call("GET", `/search/vacancies?limit=60&${query}`)).json.data
        .vacancies as any[];
    const strict = await list(
      "format=remote&grade=senior,middle&salaryMin=3000&salaryCurrency=USD&withSalary=1",
    );
    expect(strict.length).toBeGreaterThan(0);
    for (const v of strict) {
      expect(v.format).toBe("remote");
      expect(["senior", "middle"]).toContain(v.grade);
      expect(v.salaryFrom ?? v.salaryTo).toBeGreaterThan(0);
    }
    // A rouble vacancy passes a dollar threshold through the fixed rate
    expect(strict.some((v) => v.currency === "RUB")).toBe(true);
    // Without "only with pay" the ones that state none come after the rest
    const loose = await list("salaryMin=3000&salaryCurrency=USD");
    const firstBlank = loose.findIndex((v) => v.salaryFrom == null && v.salaryTo == null);
    expect(firstBlank).toBeGreaterThan(0);
    expect(
      loose.slice(firstBlank).every((v) => v.salaryFrom == null && v.salaryTo == null),
    ).toBe(true);
    // "сеньор го разраб на удалёнку": no such phrase anywhere, the Go vacancy is still first
    const slang = await list(
      `q=${encodeURIComponent("сеньор го разраб на удалёнку")}`,
    );
    expect(slang[0].title).toBe("Senior Go-разработчик");
    expect(slang.some((v) => /React/.test(v.title))).toBe(false);
  });

  let vacancyId: string;

  it("validates and creates a vacancy", async () => {
    expect(
      (await call("POST", "/vacancies", { title: "x" }, ann.token)).status,
    ).toBe(400);
    const r = await call(
      "POST",
      "/vacancies",
      {
        title: "Test QA",
        description: "Playwright + CI",
        type: "nonsense",
        location: "Remote",
      },
      ann.token,
    );
    expect(r.status).toBe(201);
    expect(r.json.data.type).toBe("fulltime");
    // The location says it, so the format is known without anyone filling it in
    expect(r.json.data.format).toBe("remote");
    expect(r.json.data.salaryFrom).toBeNull();
    expect(r.json.data.skills).toEqual([]);
    vacancyId = r.json.data.id;
    createdVacancies.push(vacancyId);

    // The facts as the form sends them: cleaned, and "to" below "from" is put right
    const facts = await call(
      "PATCH",
      `/vacancies/${vacancyId}`,
      {
        salaryFrom: 4000,
        salaryTo: 3000,
        currency: "usd",
        format: "hybrid",
        grade: "wizard",
        skills: ["Playwright", " playwright ", "CI"],
      },
      ann.token,
    );
    expect(facts.json.data).toMatchObject({
      salaryFrom: 3000,
      salaryTo: 4000,
      currency: "USD",
      format: "hybrid",
      grade: null,
      skills: ["Playwright", "CI"],
    });
    // Fields left out stay as they are
    const kept = await call(
      "PATCH",
      `/vacancies/${vacancyId}`,
      { grade: "middle" },
      ann.token,
    );
    expect(kept.json.data).toMatchObject({ salaryFrom: 3000, format: "hybrid", grade: "middle" });
  });

  it("owner cannot apply; others toggle apply and the count follows", async () => {
    expect(
      (
        await call(
          "POST",
          `/vacancies/${vacancyId}/apply`,
          undefined,
          ann.token,
        )
      ).status,
    ).toBe(400);
    const a = await call(
      "POST",
      `/vacancies/${vacancyId}/apply`,
      undefined,
      bob.token,
    );
    expect(a.json.data).toEqual({ applied: true, applicationCount: 1 });
    expect(
      (await call("GET", `/vacancies/${vacancyId}`, undefined, bob.token)).json
        .data.applied,
    ).toBe(true);
    const b = await call(
      "POST",
      `/vacancies/${vacancyId}/apply`,
      undefined,
      bob.token,
    );
    expect(b.json.data).toEqual({ applied: false, applicationCount: 0 });
  });

  it("contacts: usernames stay hidden until a request is accepted; an application is the request", async () => {
    // an applicant has already asked: the owner writing back opens contacts at once
    await call("POST", `/vacancies/${vacancyId}/apply`, undefined, bob.token);
    const hidden = await call("GET", `/vacancies/${vacancyId}/applicants`, undefined, ann.token);
    expect(hidden.json.data.applicants[0].user.tgUsername).toBeNull();
    const reply = await call("POST", "/contacts", { userId: bob.user.id, vacancyId, message: "Let's talk" }, ann.token);
    expect(reply.json.data).toMatchObject({ status: "open", tgUsername: "bob_test" });
    const shown = await call("GET", `/vacancies/${vacancyId}/applicants`, undefined, ann.token);
    expect(shown.json.data.applicants[0].user.tgUsername).toBe("bob_test");
    const annForBob = await call("GET", `/users/${ann.user.id}`, undefined, bob.token);
    expect(annForBob.json.data).toMatchObject({ tgUsername: "ann_test", contact: { status: "open" } });
    await call("POST", `/vacancies/${vacancyId}/apply`, undefined, bob.token);

    // a cold request: nothing is visible until the other side accepts
    const cat = await login({ id: 900055, first_name: "Cat", username: "cat_test", language_code: "en" });
    const before = await call("GET", `/users/${ann.user.id}`, undefined, cat.token);
    expect(before.json.data).toMatchObject({ tgUsername: null, contact: { status: "none" } });
    expect((await call("POST", "/contacts", { userId: cat.user.id }, cat.token)).status).toBe(400);
    const sent = await call("POST", "/contacts", { userId: ann.user.id, message: "Hi Ann" }, cat.token);
    expect(sent.json.data).toMatchObject({ status: "sent", tgUsername: null });
    const id = sent.json.data.requestId;
    // asking twice doesn't make a second request
    expect((await call("POST", "/contacts", { userId: ann.user.id }, cat.token)).json.data.requestId).toBe(id);
    expect((await call("GET", `/users/${ann.user.id}`, undefined, cat.token)).json.data.tgUsername).toBeNull();
    const inbox = (await call("GET", "/contacts", undefined, ann.token)).json.data as any[];
    expect(inbox[0]).toMatchObject({ id, direction: "in", status: "incoming", message: "Hi Ann" });
    expect(inbox[0].user.tgUsername).toBeNull();
    // only the recipient answers
    expect((await call("POST", `/contacts/${id}/accept`, undefined, cat.token)).status).toBe(404);
    // declining is silent: the sender still sees "sent"
    expect((await call("POST", `/contacts/${id}/decline`, undefined, ann.token)).json.data.status).toBe("declined");
    expect((await call("GET", `/users/${ann.user.id}`, undefined, cat.token)).json.data.contact.status).toBe("sent");
    // the recipient may still change their mind by writing back
    const opened = await call("POST", "/contacts", { userId: cat.user.id }, ann.token);
    expect(opened.json.data).toMatchObject({ status: "open", tgUsername: "cat_test" });
    expect((await call("GET", `/users/${ann.user.id}`, undefined, cat.token)).json.data).toMatchObject({
      tgUsername: "ann_test",
      contact: { status: "open" },
    });
    const list = (await call("GET", "/contacts", undefined, cat.token)).json.data as any[];
    expect(list[0]).toMatchObject({ direction: "out", status: "open" });
    expect(list[0].user.tgUsername).toBe("ann_test");
    await call("DELETE", "/me", undefined, cat.token);
  });

  it("applicants are owner-only and scored against the vacancy", async () => {
    expect(
      (
        await call(
          "GET",
          `/vacancies/dev-vacancy-001/applicants`,
          undefined,
          ann.token,
        )
      ).status,
    ).toBe(403);
    const r = await call(
      "GET",
      `/vacancies/dev-vacancy-001/applicants`,
      undefined,
      dev.token,
    );
    expect(r.status).toBe(200);
    const apps = r.json.data.applicants as any[];
    expect(apps.length).toBeGreaterThan(0);
    expect(apps[0].score).toBeGreaterThanOrEqual(apps[apps.length - 1].score);
    expect(apps[0].user).toHaveProperty("shortlist");
  });

  it("a vacancy with questions runs an interview before the application reaches the owner", async () => {
    const created = await call(
      "POST",
      "/vacancies",
      {
        title: "Barista",
        description: "Morning shifts",
        questions: [
          " Why coffee? ",
          "",
          "Tell about a rush hour",
          "4th",
          "5th",
        ],
      },
      bob.token,
    );
    expect(created.status).toBe(201);
    // blanks dropped, trimmed, capped at three
    expect(created.json.data.questions).toEqual([
      "Why coffee?",
      "Tell about a rush hour",
      "4th",
    ]);
    const id = created.json.data.id as string;

    const start = await call(
      "POST",
      `/vacancies/${id}/apply`,
      undefined,
      ann.token,
    );
    expect(start.json.data).toMatchObject({
      applied: false,
      applicationCount: 0,
      interview: { questions: 3 },
    });
    expect(
      (await call("GET", `/vacancies/${id}/applied`, undefined, ann.token)).json
        .data,
    ).toEqual({ applied: false, status: "interview" });
    // not an application yet
    expect(
      (await call("GET", `/vacancies/${id}/applicants`, undefined, bob.token))
        .json.data.applicants,
    ).toHaveLength(0);

    const answered = await call(
      "POST",
      `/vacancies/${id}/dev-answers`,
      { transcripts: ["I love it", "Stay calm", "Fine"] },
      ann.token,
    );
    expect(answered.status).toBe(200);
    const detail = await call("GET", `/vacancies/${id}`, undefined, ann.token);
    expect(detail.json.data).toMatchObject({
      applied: true,
      applicationStatus: "submitted",
      applicationCount: 1,
    });

    const list = await call(
      "GET",
      `/vacancies/${id}/applicants`,
      undefined,
      bob.token,
    );
    const [applicant] = list.json.data.applicants;
    expect(applicant.userId).toBe(ann.user.id);
    expect(
      applicant.answers.map((a: any) => [a.question, a.transcript]),
    ).toEqual([
      ["Why coffee?", "I love it"],
      ["Tell about a rush hour", "Stay calm"],
      ["4th", "Fine"],
    ]);
    expect(applicant.answers[0].videoUrl).toMatch(/^\/api\/media\//);

    // withdrawing a sent application lowers the count
    expect(
      (await call("POST", `/vacancies/${id}/apply`, undefined, ann.token)).json
        .data,
    ).toEqual({ applied: false, applicationCount: 0 });
    expect(
      (await call("DELETE", `/vacancies/${id}`, undefined, bob.token)).status,
    ).toBe(200);
  });

  it("only the owner can edit; blanks are refused and questions are cleaned", async () => {
    expect(
      (
        await call(
          "PATCH",
          `/vacancies/${vacancyId}`,
          { title: "Hacked" },
          bob.token,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await call(
          "PATCH",
          `/vacancies/${vacancyId}`,
          { title: "   " },
          ann.token,
        )
      ).status,
    ).toBe(400);
    expect(
      (
        await call(
          "PATCH",
          `/vacancies/${vacancyId}`,
          { type: "gig" },
          ann.token,
        )
      ).status,
    ).toBe(400);

    const edited = await call(
      "PATCH",
      `/vacancies/${vacancyId}`,
      {
        title: "Senior Barista",
        location: " Berlin ",
        questions: [" Why us? ", "", "x"],
      },
      ann.token,
    );
    expect(edited.status).toBe(200);
    expect(edited.json.data).toMatchObject({
      title: "Senior Barista",
      location: "Berlin",
      questions: ["Why us?", "x"],
    });
    // fields left out stay as they were
    const detail = await call("GET", `/vacancies/${vacancyId}`);
    expect(detail.json.data.description).toBe(edited.json.data.description);
    expect(detail.json.data.title).toBe("Senior Barista");
  });

  it("only the owner can delete", async () => {
    expect(
      (await call("DELETE", `/vacancies/${vacancyId}`, undefined, bob.token))
        .status,
    ).toBe(403);
    expect(
      (await call("DELETE", `/vacancies/${vacancyId}`, undefined, ann.token))
        .status,
    ).toBe(200);
    createdVacancies.splice(createdVacancies.indexOf(vacancyId), 1);
    expect((await call("GET", `/vacancies/${vacancyId}`)).status).toBe(404);
  });
});

/** Smallest valid one-page PDF with the given text, for resume uploads */
function tinyPdf(text: string): Buffer {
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
  out +=
    `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` +
    offs.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, "latin1");
}

describe("uploads", () => {
  async function upload(path: string, file: Blob, name: string, token: string) {
    const form = new FormData();
    form.append("file", file, name);
    const res = await fetch(`${API}/api${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "X-Cadry-No-AI": "1" },
      body: form,
    });
    return { status: res.status, json: (await res.json()) as Json };
  }

  it("stores a PDF resume, extracts its text and serves it from /api/media", async () => {
    const pdf = tinyPdf("Ann Tester QA Engineer");
    const r = await upload(
      "/upload/resume",
      new Blob([pdf], { type: "application/pdf" }),
      "cv.pdf",
      ann.token,
    );
    expect(r.status).toBe(200);
    expect(r.json.data.resumeUrl).toMatch(
      /^\/api\/media\/resumes\/[a-z0-9]+-[0-9a-f-]{36}\.pdf$/,
    );
    expect(r.json.data.resumeText).toContain("Ann Tester QA Engineer");

    const file = await fetch(`${API}${r.json.data.resumeUrl}`);
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("application/pdf");
    expect(file.headers.get("cache-control")).toContain("immutable");
    expect(Buffer.from(await file.arrayBuffer()).equals(Buffer.from(pdf))).toBe(
      true,
    );

    // video players seek with Range requests
    const part = await fetch(`${API}${r.json.data.resumeUrl}`, {
      headers: { Range: "bytes=0-3" },
    });
    expect(part.status).toBe(206);
    expect(part.headers.get("content-range")).toMatch(/^bytes 0-3\//);
    expect(await part.text()).toBe("%PDF");
  });

  it("re-encodes avatars to webp without metadata", async () => {
    const photo = await sharp({
      create: { width: 1200, height: 800, channels: 3, background: "#4a7" },
    })
      .jpeg()
      .withExif({ IFD0: { Make: "LeakyPhone" } })
      .toBuffer();
    const r = await upload(
      "/upload",
      new Blob([photo], { type: "image/jpeg" }),
      "me.jpg",
      ann.token,
    );
    expect(r.status).toBe(200);
    expect(r.json.data.url).toMatch(
      /^\/api\/media\/images\/[a-z0-9]+-[0-9a-f-]{36}\.webp$/,
    );

    const stored = Buffer.from(
      await (await fetch(`${API}${r.json.data.url}`)).arrayBuffer(),
    );
    const meta = await sharp(stored).metadata();
    expect(meta).toMatchObject({ format: "webp", width: 512, height: 512 });
    expect(meta.exif).toBeUndefined();
  });

  it("serves only known media keys", async () => {
    expect(
      (await fetch(`${API}/api/media/video-notes/missing.mp4`)).status,
    ).toBe(404);
    expect((await fetch(`${API}/api/media/other/file.mp4`)).status).toBe(404);
    expect(
      (await fetch(`${API}/api/media/resumes/..%2F..%2Fsecret`)).status,
    ).toBe(404);
  });

  it("reads the text of a job description file without storing it", async () => {
    const pdf = await upload(
      "/upload/vacancy-text",
      new Blob([tinyPdf("Senior Go developer wanted")], { type: "application/pdf" }),
      "job.pdf",
      ann.token,
    );
    expect(pdf.status).toBe(200);
    expect(pdf.json.data.text).toContain("Senior Go developer wanted");

    const txt = await upload(
      "/upload/vacancy-text",
      new Blob(["Media buyer, remote"], { type: "text/plain" }),
      "job.txt",
      ann.token,
    );
    expect(txt.json.data.text).toBe("Media buyer, remote");

    const png = await upload(
      "/upload/vacancy-text",
      new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: "image/png" }),
      "job.png",
      ann.token,
    );
    expect(png.status).toBe(400);
  });

  it("rejects non-PDF resumes and non-image avatars", async () => {
    const pdfAsPng = await upload(
      "/upload/resume",
      new Blob([tinyPdf("x")], { type: "image/png" }),
      "cv.png",
      ann.token,
    );
    expect(pdfAsPng.status).toBe(400);
    const txt = await upload(
      "/upload",
      new Blob(["hello"], { type: "text/plain" }),
      "a.txt",
      ann.token,
    );
    expect(txt.status).toBe(400);
  });
});

describe("plans, limits and AI gates", () => {
  const setPlan = (plan: string, token = ann.token) =>
    call("POST", "/billing/dev-activate", { plan }, token);

  afterAll(async () => {
    await setPlan("free");
  });

  it("reports the free plan with its limits", async () => {
    const r = await call("GET", "/billing", undefined, ann.token);
    expect(r.status).toBe(200);
    expect(r.json.data).toMatchObject({
      plan: "free",
      planUntil: null,
      limits: { vacancies: 1, shortlist: 20 },
    });
    expect(r.json.data.usage.search).toBe(0);
  });

  it("serves exactly the plan table the web app shows", async () => {
    // The API (Go) and the web (@cadry/types) each carry the table; this keeps them in step
    for (const plan of PLANS) {
      await call("POST", "/billing/dev-activate", { plan }, ann.token);
      const r = await call("GET", "/billing", undefined, ann.token);
      expect(r.json.data.plan).toBe(plan);
      expect(r.json.data.limits).toEqual(PLAN_LIMITS[plan]);
    }
    await call("POST", "/billing/dev-activate", { plan: "free" }, ann.token);
  });

  it("caps vacancies on free with a plan_limit error", async () => {
    const first = await call(
      "POST",
      "/vacancies",
      { title: "Cap 1", description: "first one" },
      ann.token,
    );
    expect(first.status).toBe(201);
    createdVacancies.push(first.json.data.id);
    const second = await call(
      "POST",
      "/vacancies",
      { title: "Cap 2", description: "over the limit" },
      ann.token,
    );
    expect(second.status).toBe(403);
    expect(second.json.code).toBe("plan_limit");
  });

  it("locks paid AI features by plan before anything else", async () => {
    for (const [path, body] of [
      ["/ai/analysis", { candidateId: CANDIDATE_ID }],
      ["/ai/compare", { userIds: [CANDIDATE_ID, bob.user.id] }],
      ["/saved-searches", { query: "go" }],
    ] as const) {
      const r = await call("POST", path, body, ann.token);
      expect(r.status, path).toBe(403);
      expect(r.json.code).toBe("plan_limit");
    }
  });

  it("writes a vacancy with AI on any plan (AI itself is off for test traffic)", async () => {
    const r = await call("POST", "/ai/vacancy-draft", { brief: "Senior Go developer, remote" }, ann.token);
    expect(r.status).toBe(503);
    // the dialog version of the same thing
    const chat = await call("POST", "/ai/vacancy-chat", { messages: [{ role: "user", content: "Senior Go developer" }] }, ann.token);
    expect(chat.status).toBe(503);
  });

  it("unlocks them on a paid plan (AI itself is off for test traffic)", async () => {
    await setPlan("max");
    expect(
      (await call("GET", "/billing", undefined, ann.token)).json.data.plan,
    ).toBe("max");
    expect(
      (await call("POST", "/ai/analysis", { candidateId: CANDIDATE_ID }, ann.token))
        .status,
    ).toBe(503);

    const saved = await call(
      "POST",
      "/saved-searches",
      { query: "Senior Go developer" },
      ann.token,
    );
    expect(saved.status).toBe(201);
    const list = await call("GET", "/saved-searches", undefined, ann.token);
    expect(list.json.data.map((s: any) => s.query)).toContain(
      "Senior Go developer",
    );
    expect(
      (
        await call(
          "DELETE",
          `/saved-searches/${saved.json.data.id}`,
          undefined,
          ann.token,
        )
      ).status,
    ).toBe(200);
  });

  it("search without AI says it ranked by keywords", async () => {
    const r = await call("POST", "/search", { query: "react" }, ann.token);
    expect(r.status).toBe(200);
    expect(r.json.data.ranking).toBe("keyword");
  });

  it("rejects invoices for unknown plans", async () => {
    expect(
      (await call("POST", "/billing/invoice", { plan: "gold" }, ann.token))
        .status,
    ).toBe(400);
  });

  it("counts profile views; the viewer list needs a paid plan", async () => {
    await setPlan("free");
    await call("GET", `/users/${ann.user.id}`, undefined, bob.token);
    const free = await call("GET", "/me/views", undefined, ann.token);
    expect(free.json.data.views30d).toBeGreaterThanOrEqual(1);
    expect(free.json.data.viewers).toBeNull();

    await setPlan("pro");
    const pro = await call("GET", "/me/views", undefined, ann.token);
    expect(pro.json.data.viewers.map((v: any) => v.id)).toContain(bob.user.id);
  });
});

describe("consent, reports and account deletion", () => {
  it("accepts only the current version of the terms", async () => {
    expect(
      (await call("GET", "/auth/me", undefined, bob.token)).json.data
        .consentVersion,
    ).toBeNull();
    const old = await call(
      "POST",
      "/me/consent",
      { version: "2020-01-01" },
      bob.token,
    );
    expect(old.status).toBe(409);
    const ok = await call(
      "POST",
      "/me/consent",
      { version: LEGAL_VERSION },
      bob.token,
    );
    expect(ok.status).toBe(200);
    expect(ok.json.data.consentVersion).toBe(LEGAL_VERSION);
    // other people never see it
    expect(
      (await call("GET", `/users/${bob.user.id}`, undefined, ann.token)).json
        .data.consentVersion,
    ).toBeUndefined();
  });

  it("files a report and rejects bad or self reports", async () => {
    const bad = await call(
      "POST",
      "/reports",
      { targetType: "user", targetId: CANDIDATE_ID, reason: "boring" },
      ann.token,
    );
    expect(bad.status).toBe(400);
    const self = await call(
      "POST",
      "/reports",
      { targetType: "user", targetId: ann.user.id, reason: "spam" },
      ann.token,
    );
    expect(self.status).toBe(400);
    const missing = await call(
      "POST",
      "/reports",
      { targetType: "vacancy", targetId: "nope", reason: "spam" },
      ann.token,
    );
    expect(missing.status).toBe(404);
    const ok = await call(
      "POST",
      "/reports",
      {
        targetType: "user",
        targetId: bob.user.id,
        reason: "fake",
        comment: "test",
      },
      ann.token,
    );
    expect(ok.status).toBe(200);
    expect(
      (
        await call("POST", "/reports", {
          targetType: "user",
          targetId: bob.user.id,
          reason: "fake",
        })
      ).status,
    ).toBe(401);
  });

  it("deletes the account with its files; the next sign-in starts from scratch", async () => {
    let dee = await login(DEE);
    await call("POST", "/me/consent", { version: LEGAL_VERSION }, dee.token);
    const resume = await (async () => {
      const form = new FormData();
      form.append(
        "file",
        new Blob([tinyPdf("Dee resume")], { type: "application/pdf" }),
        "cv.pdf",
      );
      const res = await fetch(`${API}/api/upload/resume`, {
        method: "POST",
        headers: { Authorization: `Bearer ${dee.token}` },
        body: form,
      });
      return ((await res.json()) as Json).data.resumeUrl as string;
    })();
    expect((await fetch(`${API}${resume}`)).status).toBe(200);

    const del = await call("DELETE", "/me", undefined, dee.token);
    expect(del.status).toBe(200);
    expect((await fetch(`${API}${resume}`)).status).toBe(404);
    expect((await call("GET", `/users/${dee.user.id}`)).status).toBe(404);

    const oldId = dee.user.id;
    dee = await login(DEE);
    expect(dee.user.id).not.toBe(oldId);
    expect(dee.user).toMatchObject({
      consentVersion: null,
      resumeUrl: null,
      onboarded: false,
    });
    await call("DELETE", "/me", undefined, dee.token);
  });
});

describe("web workspace sign-in", () => {
  it("hands out a one-time bot link and reports it as pending until confirmed", async () => {
    const start = await call("POST", "/auth/web/start");
    expect(start.status).toBe(200);
    const { loginId, botUrl } = start.json.data;
    expect(botUrl).toBe(
      `https://t.me/${process.env.TELEGRAM_BOT_USERNAME}?start=login_${loginId}`,
    );
    expect(loginId.length).toBeLessThanOrEqual(58); // "login_" + id fits Telegram's 64-char start parameter
    expect((await call("GET", `/auth/web/${loginId}`)).json.data).toEqual({
      status: "pending",
    });
    expect((await call("GET", "/auth/web/not-a-login")).status).toBe(404);
  });
});
