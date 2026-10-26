import type { Bot } from "grammy";
import type { Plan } from "@cadry/types";
import { PLAN_LIMITS } from "@cadry/types";
import { db } from "./db.js";
import { PLAN_PERIOD_DAYS, effectivePlan } from "./plans.js";

/** Telegram Stars subscriptions renew every 30 days; this is the only period the Bot API accepts */
export const SUBSCRIPTION_PERIOD_SECONDS = 30 * 24 * 60 * 60;

type PaidPlan = Exclude<Plan, "free">;

export function isPaidPlan(value: unknown): value is PaidPlan {
  return value === "pro" || value === "max";
}

/** Invoice payload: who pays for what. Telegram caps it at 128 bytes. */
export function encodeInvoicePayload(userId: string, plan: PaidPlan): string {
  return JSON.stringify({ u: userId, p: plan });
}

export function decodeInvoicePayload(payload: string): { userId: string; plan: PaidPlan } | null {
  try {
    const parsed = JSON.parse(payload) as { u?: unknown; p?: unknown };
    if (typeof parsed.u !== "string" || !isPaidPlan(parsed.p)) return null;
    return { userId: parsed.u, plan: parsed.p };
  } catch {
    return null;
  }
}

/** Price check for pre_checkout_query: the amount must match the plan we sell today. */
export function isValidCharge(plan: PaidPlan, currency: string, amount: number): boolean {
  return currency === "XTR" && amount === PLAN_LIMITS[plan].priceStars;
}

const addDays = (date: Date, days: number) => new Date(date.getTime() + days * 24 * 60 * 60 * 1000);

/**
 * Apply a successful payment. Idempotent on the charge id, so a redelivered
 * update never extends the plan twice. A renewal of the same plan extends from
 * the current end date; a switch to another plan starts a fresh period now.
 */
export async function applyPayment(args: {
  userId: string;
  plan: PaidPlan;
  stars: number;
  chargeId: string;
  recurring: boolean;
  /** Unix seconds Telegram reports for a subscription; preferred over our own math */
  subscriptionExpiresAt?: number;
}): Promise<{ applied: boolean; planUntil: Date; previousPlan: Plan }> {
  return db.$transaction(async (tx) => {
    const user = await tx.user.findUniqueOrThrow({
      where: { id: args.userId },
      select: { plan: true, planUntil: true },
    });
    const previousPlan = effectivePlan(user);

    const existing = await tx.payment.findUnique({ where: { telegramChargeId: args.chargeId } });
    if (existing) return { applied: false, planUntil: user.planUntil ?? new Date(), previousPlan };

    const now = new Date();
    const base = previousPlan === args.plan && user.planUntil && user.planUntil > now ? user.planUntil : now;
    const planUntil = args.subscriptionExpiresAt
      ? new Date(args.subscriptionExpiresAt * 1000)
      : addDays(base, PLAN_PERIOD_DAYS);

    await tx.payment.create({
      data: {
        userId: args.userId,
        plan: args.plan,
        stars: args.stars,
        telegramChargeId: args.chargeId,
        recurring: args.recurring,
      },
    });
    await tx.user.update({ where: { id: args.userId }, data: { plan: args.plan, planUntil } });
    return { applied: true, planUntil, previousPlan };
  });
}

/**
 * After switching plans, stop the old plan's Stars subscription so the user
 * isn't billed for both. Best effort: a failure here must not undo the payment.
 */
export async function cancelOtherSubscriptions(bot: Bot, telegramId: bigint, userId: string, keepPlan: PaidPlan) {
  const others = await db.payment.findMany({
    where: { userId, recurring: true, plan: { not: keepPlan } },
    orderBy: { createdAt: "desc" },
    take: 3,
  });
  for (const p of others) {
    try {
      await bot.api.editUserStarSubscription(Number(telegramId), p.telegramChargeId, true);
    } catch (err) {
      console.error("[billing] could not cancel subscription", p.telegramChargeId, err);
    }
  }
}

/** Account deletion: stop every recurring Stars subscription the user has. Best effort. */
export async function cancelAllSubscriptions(bot: Bot, telegramId: bigint, userId: string) {
  const recurring = await db.payment.findMany({
    where: { userId, recurring: true },
    orderBy: { createdAt: "desc" },
    take: 5,
  });
  for (const p of recurring) {
    try {
      await bot.api.editUserStarSubscription(Number(telegramId), p.telegramChargeId, true);
    } catch (err) {
      // already cancelled or expired subscriptions answer 400
      console.error("[billing] could not cancel subscription", p.telegramChargeId, err);
    }
  }
}
