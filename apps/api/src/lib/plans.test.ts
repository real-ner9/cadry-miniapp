import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PLAN_LIMITS } from "@cadry/types";
import { db, shutdown } from "./db.js";
import { consumeAiUsage, effectivePlan, getAiUsageToday, refundAiUsage } from "./plans.js";

const TG_ID = 900004n;
let userId: string;

beforeAll(async () => {
  await db.user.deleteMany({ where: { telegramId: TG_ID } });
  userId = (await db.user.create({ data: { telegramId: TG_ID, tgFirstName: "Quota" } })).id;
});

afterAll(async () => {
  await db.user.deleteMany({ where: { telegramId: TG_ID } });
  await shutdown();
});

describe("effectivePlan", () => {
  it("keeps a paid plan only while planUntil is ahead", () => {
    const later = new Date(Date.now() + 60_000);
    const earlier = new Date(Date.now() - 60_000);
    expect(effectivePlan({ plan: "max", planUntil: later })).toBe("max");
    expect(effectivePlan({ plan: "max", planUntil: earlier })).toBe("free");
    expect(effectivePlan({ plan: "pro", planUntil: null })).toBe("free");
    expect(effectivePlan({ plan: "bogus", planUntil: later })).toBe("free");
  });
});

describe("consumeAiUsage", () => {
  it("counts up to the daily cap and never past it, even in parallel", async () => {
    const cap = PLAN_LIMITS.free.daily.search;
    const results = await Promise.all(Array.from({ length: cap + 3 }, () => consumeAiUsage(userId, "search", "free")));
    expect(results.filter(Boolean)).toHaveLength(cap);
    expect((await getAiUsageToday(userId)).search).toBe(cap);
  });

  it("gives a use back after a failed AI call", async () => {
    const before = (await getAiUsageToday(userId)).search;
    await refundAiUsage(userId, "search");
    expect((await getAiUsageToday(userId)).search).toBe(before - 1);
    expect(await consumeAiUsage(userId, "search", "free")).toBe(true);
  });

  it("refuses actions a plan doesn't include", async () => {
    expect(await consumeAiUsage(userId, "analysis", "free")).toBe(false);
    expect(await consumeAiUsage(userId, "analysis", "max")).toBe(true);
  });
});
