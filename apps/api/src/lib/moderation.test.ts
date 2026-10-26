import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, shutdown } from "./db.js";
import { AUTO_HIDE_REPORTS, fileReport, resolveReports, visibleUser, visibleVacancy } from "./moderation.js";

const TG_IDS = [900010n, 900011n, 900012n, 900013n];
let target: string;
let reporters: string[];
let vacancyId: string;

beforeAll(async () => {
  await db.user.deleteMany({ where: { telegramId: { in: TG_IDS } } });
  const users = await Promise.all(
    TG_IDS.map((telegramId, i) => db.user.create({ data: { telegramId, tgFirstName: `Mod${i}`, onboarded: true } })),
  );
  [target, ...reporters] = users.map((u) => u.id);
  vacancyId = (await db.vacancy.create({ data: { userId: target, title: "Too good to be true", description: "Pay 50$ to start" } })).id;
});

afterAll(async () => {
  await db.report.deleteMany({ where: { targetId: { in: [target, vacancyId] } } });
  await db.user.deleteMany({ where: { telegramId: { in: TG_IDS } } });
  await shutdown();
});

const isVisible = async (id: string) => (await db.user.count({ where: { id, ...visibleUser } })) === 1;

describe("fileReport", () => {
  it("refuses self-reports and unknown targets", async () => {
    expect(await fileReport(target, { targetType: "user", targetId: target, reason: "spam" })).toEqual({ ok: false, error: "self" });
    expect(await fileReport(reporters[0], { targetType: "vacancy", targetId: "nope", reason: "spam" })).toEqual({
      ok: false,
      error: "not_found",
    });
  });

  it("counts one open report per person and hides the target at the threshold", async () => {
    expect(AUTO_HIDE_REPORTS).toBe(3);
    const first = await fileReport(reporters[0], { targetType: "user", targetId: target, reason: "video" });
    expect(first).toMatchObject({ ok: true, openReports: 1, autoHidden: false, created: true });

    // the same person again only updates the reason
    const again = await fileReport(reporters[0], { targetType: "user", targetId: target, reason: "fake" });
    expect(again).toMatchObject({ ok: true, openReports: 1, created: false });

    await fileReport(reporters[1], { targetType: "user", targetId: target, reason: "video" });
    expect(await isVisible(target)).toBe(true);
    const third = await fileReport(reporters[2], { targetType: "user", targetId: target, reason: "offensive" });
    expect(third).toMatchObject({ ok: true, openReports: 3, autoHidden: true });
    expect(await isVisible(target)).toBe(false);
  });

  it("a moderator's keep closes the reports and restores the profile", async () => {
    expect(await resolveReports("user", target, false)).toEqual({ changed: true });
    expect(await isVisible(target)).toBe(true);
    expect(await db.report.count({ where: { targetId: target, resolvedAt: null } })).toBe(0);

    // closed reports don't count, and a reporter can complain again
    const fresh = await fileReport(reporters[0], { targetType: "user", targetId: target, reason: "spam" });
    expect(fresh).toMatchObject({ ok: true, openReports: 1, created: true, autoHidden: false });
  });

  it("hiding a user also hides their vacancies", async () => {
    expect(await db.vacancy.count({ where: { id: vacancyId, ...visibleVacancy } })).toBe(1);
    await resolveReports("user", target, true);
    expect(await db.vacancy.count({ where: { id: vacancyId, ...visibleVacancy } })).toBe(0);
    await resolveReports("user", target, false);
  });

  it("a vacancy can be hidden on its own", async () => {
    await fileReport(reporters[0], { targetType: "vacancy", targetId: vacancyId, reason: "spam" });
    expect(await resolveReports("vacancy", vacancyId, true)).toEqual({ changed: true });
    expect(await db.vacancy.count({ where: { id: vacancyId, ...visibleVacancy } })).toBe(0);
    expect(await isVisible(target)).toBe(true);
  });
});
