import type { Context } from "hono";
import type { AiUsageKind, ApiResponse, Plan, PlanFeature } from "@cadry/types";
import { PLAN_LIMITS, PLAN_LIMIT_ERROR, planHas } from "@cadry/types";
import { db } from "./db.js";

export const PLAN_PERIOD_DAYS = 30;

/** The plan in effect right now: a paid plan lapses to free once planUntil passes. */
export function effectivePlan(user: { plan: string; planUntil: Date | null }): Plan {
  if ((user.plan === "pro" || user.plan === "max") && user.planUntil && user.planUntil > new Date()) {
    return user.plan;
  }
  return "free";
}

export async function getUserPlan(userId: string | null): Promise<Plan> {
  if (!userId) return "free";
  const user = await db.user.findUnique({ where: { id: userId }, select: { plan: true, planUntil: true } });
  return user ? effectivePlan(user) : "free";
}

/** Plan + language, which every AI feature needs together */
export async function getAiViewer(userId: string) {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { plan: true, planUntil: true, language: true },
  });
  return {
    plan: user ? effectivePlan(user) : ("free" as Plan),
    language: user?.language === "ru" ? ("ru" as const) : ("en" as const),
  };
}

function utcDay(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

/**
 * Count one metered AI action against today's cap. Returns false (and counts
 * nothing) when the cap is reached — the check and increment are one statement,
 * so parallel requests can't overshoot.
 */
export async function consumeAiUsage(userId: string, kind: AiUsageKind, plan: Plan): Promise<boolean> {
  const limit = PLAN_LIMITS[plan].daily[kind];
  if (limit <= 0) return false;
  const rows = await db.$queryRaw<{ count: number }[]>`
    INSERT INTO "AiUsage" ("userId", "day", "kind", "count")
    VALUES (${userId}, ${utcDay()}, ${kind}, 1)
    ON CONFLICT ("userId", "day", "kind")
    DO UPDATE SET "count" = "AiUsage"."count" + 1
    WHERE "AiUsage"."count" < ${limit}
    RETURNING "count"`;
  return rows.length > 0;
}

/** Give back a counted action whose AI call failed, so errors don't eat the quota. */
export async function refundAiUsage(userId: string, kind: AiUsageKind): Promise<void> {
  await db.aiUsage.updateMany({
    where: { userId, day: utcDay(), kind, count: { gt: 0 } },
    data: { count: { decrement: 1 } },
  });
}

export async function getAiUsageToday(userId: string): Promise<Record<AiUsageKind, number>> {
  const rows = await db.aiUsage.findMany({ where: { userId, day: utcDay() } });
  const usage: Record<AiUsageKind, number> = { search: 0, analysis: 0, compare: 0, vacancyDraft: 0, profileReview: 0 };
  for (const r of rows) if (r.kind in usage) usage[r.kind as AiUsageKind] = r.count;
  return usage;
}

export function planLimitResponse(c: Context, error: string) {
  return c.json<ApiResponse>({ success: false, error, code: PLAN_LIMIT_ERROR }, 403);
}

export function requireFeature(c: Context, plan: Plan, feature: PlanFeature) {
  return planHas(plan, feature) ? null : planLimitResponse(c, `This feature needs a higher plan (${feature})`);
}
