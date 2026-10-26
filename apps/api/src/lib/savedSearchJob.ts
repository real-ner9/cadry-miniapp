import { planHas } from "@cadry/types";
import { db } from "./db.js";
import { visibleUser } from "./moderation.js";
import { toUser } from "./mappers.js";
import { effectivePlan } from "./plans.js";
import { isAiEnabled } from "./ai/client.js";
import { AI_POOL_SIZE, rankCandidates } from "./ai/match.js";
import { notifyUser } from "../bot/bot.js";
import { botMessages } from "../bot/messages.js";

/** Only strong matches are worth a bot message */
const NOTIFY_MIN_SCORE = 60;
const MAX_LINES = 5;
const INTERVAL_MS = 60 * 60 * 1000;

let running = false;

/**
 * Check every saved search against profiles created or edited since its last
 * check and message the owner about strong new matches. Claude only runs for
 * searches that actually have new candidates, so a quiet hour costs nothing.
 */
export async function runSavedSearchCheck(): Promise<{ checked: number; notified: number }> {
  if (running || !isAiEnabled()) return { checked: 0, notified: 0 };
  running = true;
  let checked = 0;
  let notified = 0;
  try {
    const searches = await db.savedSearch.findMany({
      include: {
        user: { select: { id: true, plan: true, planUntil: true, language: true, telegramId: true } },
        vacancy: { select: { title: true, description: true } },
      },
    });

    for (const s of searches) {
      const plan = effectivePlan(s.user);
      if (!planHas(plan, "savedSearches")) continue;

      const startedAt = new Date();
      const fresh = await db.user.findMany({
        where: {
          ...visibleUser,
          updatedAt: { gt: s.lastCheckedAt },
          id: { notIn: [s.userId, ...s.notifiedUserIds] },
        },
        orderBy: { updatedAt: "desc" },
        take: AI_POOL_SIZE,
      });
      await db.savedSearch.update({ where: { id: s.id }, data: { lastCheckedAt: startedAt } });
      if (fresh.length === 0) continue;
      checked++;

      const language = s.user.language === "ru" ? "ru" : "en";
      const query = s.vacancy ? `${s.query}\n\n${s.vacancy.title}\n\n${s.vacancy.description}` : s.query;
      let matches;
      try {
        matches = await rankCandidates(query, fresh.map((r) => toUser(r)), { plan, language });
      } catch (err) {
        console.error("[saved-search] ranking failed", s.id, err);
        continue;
      }
      const strong = (matches ?? []).filter((m) => m.score >= NOTIFY_MIN_SCORE);
      if (strong.length === 0) continue;

      const byId = new Map(fresh.map((r) => [r.id, r]));
      const lines = strong.slice(0, MAX_LINES).map((m) => {
        const u = byId.get(m.id)!;
        return `• ${u.name ?? u.tgFirstName}${u.title ? `, ${u.title}` : ""} — ${m.score}%`;
      });
      await db.savedSearch.update({
        where: { id: s.id },
        data: { notifiedUserIds: { push: strong.map((m) => m.id) } },
      });
      await notifyUser(s.user, (lang) => botMessages[lang].savedSearchMatches(s.query, lines), {
        label: "openSearch",
        path: s.vacancyId ? `/?tab=ai&vacancy=${s.vacancyId}` : "/?tab=ai",
      });
      notified++;
    }
  } finally {
    running = false;
  }
  return { checked, notified };
}

let timer: NodeJS.Timeout | null = null;

export function startSavedSearchJob(): void {
  if (timer) return;
  timer = setInterval(() => {
    runSavedSearchCheck().catch((err) => console.error("[saved-search] check failed:", err));
  }, INTERVAL_MS);
  timer.unref();
}

export function stopSavedSearchJob(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
