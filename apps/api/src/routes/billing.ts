import { Hono } from "hono";
import type { ApiResponse, BillingStatus, Plan } from "@cadry/types";
import { PLAN_LIMITS } from "@cadry/types";
import { db } from "../lib/db.js";
import { env } from "../lib/env.js";
import { authMiddleware } from "../middleware/auth.js";
import { PLAN_PERIOD_DAYS, effectivePlan, getAiUsageToday } from "../lib/plans.js";
import { isPaidPlan } from "../lib/billing.js";
import { createPlanInvoice, getBot } from "../bot/bot.js";

type AuthEnv = { Variables: { userId: string } };

export const billingRoutes = new Hono<AuthEnv>();
billingRoutes.use("*", authMiddleware);

// GET /api/billing — current plan, today's AI usage and limits
billingRoutes.get("/", async (c) => {
  const userId = c.get("userId");
  const user = await db.user.findUnique({ where: { id: userId }, select: { plan: true, planUntil: true } });
  if (!user) return c.json<ApiResponse>({ success: false, error: "User not found" }, 404);

  const plan = effectivePlan(user);
  const [usage, vacancies, shortlist, savedSearches] = await Promise.all([
    getAiUsageToday(userId),
    db.vacancy.count({ where: { userId } }),
    db.shortlist.count({ where: { ownerId: userId } }),
    db.savedSearch.count({ where: { userId } }),
  ]);

  return c.json<ApiResponse<BillingStatus>>({
    success: true,
    data: {
      plan,
      planUntil: plan === "free" ? null : user.planUntil!.toISOString(),
      usage,
      limits: PLAN_LIMITS[plan],
      counts: { vacancies, shortlist, savedSearches },
      paymentsEnabled: getBot() !== null,
    },
  });
});

// POST /api/billing/invoice { plan } — Telegram Stars invoice link for invoice.openUrl()
billingRoutes.post("/invoice", async (c) => {
  const body = await c.req.json<{ plan?: string }>().catch(() => ({}) as { plan?: string });
  if (!isPaidPlan(body.plan)) return c.json<ApiResponse>({ success: false, error: "Unknown plan" }, 400);
  if (!getBot()) return c.json<ApiResponse>({ success: false, error: "Payments are unavailable" }, 503);

  const user = await db.user.findUnique({ where: { id: c.get("userId") }, select: { id: true, language: true } });
  if (!user) return c.json<ApiResponse>({ success: false, error: "User not found" }, 404);

  const url = await createPlanInvoice(user, body.plan);
  return c.json<ApiResponse<{ url: string }>>({ success: true, data: { url } });
});

// POST /api/billing/dev-activate { plan } — switch plans without paying (dev only)
billingRoutes.post("/dev-activate", async (c) => {
  if (!env.allowUnsignedInitData) return c.json<ApiResponse>({ success: false, error: "Not found" }, 404);
  const body = await c.req.json<{ plan?: string }>().catch(() => ({}) as { plan?: string });
  const plan: Plan = isPaidPlan(body.plan) ? body.plan : "free";
  const planUntil = plan === "free" ? null : new Date(Date.now() + PLAN_PERIOD_DAYS * 24 * 60 * 60 * 1000);
  await db.user.update({ where: { id: c.get("userId") }, data: { plan, planUntil } });
  await db.aiUsage.deleteMany({ where: { userId: c.get("userId") } });
  return c.json<ApiResponse<{ plan: Plan }>>({ success: true, data: { plan } });
});
