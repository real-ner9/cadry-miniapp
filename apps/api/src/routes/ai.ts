import { createHash } from "crypto";
import { Hono, type Context } from "hono";
import type { AiUsageKind, ApiResponse, CandidateAnalysis, CompareResult, Plan, ProfileReview, VacancyDraft } from "@cadry/types";
import { db } from "../lib/db.js";
import { visibleUser } from "../lib/moderation.js";
import { toUser } from "../lib/mappers.js";
import { authMiddleware } from "../middleware/auth.js";
import { isAiEnabled } from "../lib/ai/client.js";
import { analyzeCandidate, compareCandidates, draftVacancy, reviewProfile } from "../lib/ai/features.js";
import { consumeAiUsage, getAiViewer, planLimitResponse, refundAiUsage, requireFeature } from "../lib/plans.js";
import { TtlCache } from "../lib/ttlCache.js";

type AuthEnv = { Variables: { userId: string } };

export const aiRoutes = new Hono<AuthEnv>();
aiRoutes.use("*", authMiddleware);

// Repeat requests for the same inputs are free: keys include every input and the
// candidates' updatedAt, so an edited profile gets a fresh answer.
const cache = new TtlCache<unknown>(60 * 60 * 1000);
const cacheKey = (parts: unknown[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");

const aiUnavailable = (c: Context) =>
  c.json<ApiResponse>({ success: false, error: "AI is not configured" }, 503);
const aiFailed = (c: Context) =>
  c.json<ApiResponse>({ success: false, error: "AI could not answer, please try again" }, 502);

/**
 * Shared flow for metered AI actions: serve from cache, else charge one use,
 * run, and give the use back when the model fails.
 */
async function metered<T>(
  c: Context<AuthEnv>,
  kind: AiUsageKind,
  plan: Plan,
  key: string,
  run: () => Promise<T | null>,
) {
  const hit = cache.get(key) as T | undefined;
  if (hit) return c.json<ApiResponse<T>>({ success: true, data: hit });

  const userId = c.get("userId");
  if (!(await consumeAiUsage(userId, kind, plan))) return planLimitResponse(c, "Daily AI limit reached for your plan");
  try {
    const result = await run();
    if (!result) {
      await refundAiUsage(userId, kind);
      return aiFailed(c);
    }
    cache.set(key, result);
    return c.json<ApiResponse<T>>({ success: true, data: result });
  } catch (err) {
    console.error(`[ai] ${kind} failed:`, err);
    await refundAiUsage(userId, kind);
    return aiFailed(c);
  }
}

/** Role text for analysis/compare: a vacancy's title + description, or a free-text request */
async function resolveRole(vacancyId: unknown, query: unknown): Promise<string | null> {
  if (typeof vacancyId === "string" && vacancyId) {
    const v = await db.vacancy.findUnique({ where: { id: vacancyId }, select: { title: true, description: true } });
    if (v) return `${v.title}\n\n${v.description}`;
  }
  return typeof query === "string" && query.trim() ? query.trim().slice(0, 2000) : null;
}

// POST /api/ai/analysis { candidateId, vacancyId?, query? } — Max: deep candidate analysis
aiRoutes.post("/analysis", async (c) => {
  const { plan, language } = await getAiViewer(c.get("userId"));
  const locked = requireFeature(c, plan, "deepAnalysis");
  if (locked) return locked;
  if (!isAiEnabled(c)) return aiUnavailable(c);

  const body = await c.req.json<{ candidateId?: string; vacancyId?: string; query?: string }>().catch(() => null);
  const row = body?.candidateId ? await db.user.findUnique({ where: { id: body.candidateId } }) : null;
  if (!row || !row.onboarded || row.hiddenAt) return c.json<ApiResponse>({ success: false, error: "User not found" }, 404);

  const role = await resolveRole(body?.vacancyId, body?.query);
  const key = cacheKey(["analysis", plan, language, row.id, row.updatedAt, role]);
  return metered<CandidateAnalysis>(c, "analysis", plan, key, () =>
    analyzeCandidate(toUser(row), role, { plan, language }),
  );
});

// POST /api/ai/compare { userIds: 2-4, vacancyId?, query? } — Max: side-by-side comparison
aiRoutes.post("/compare", async (c) => {
  const { plan, language } = await getAiViewer(c.get("userId"));
  const locked = requireFeature(c, plan, "compare");
  if (locked) return locked;
  if (!isAiEnabled(c)) return aiUnavailable(c);

  const body = await c.req.json<{ userIds?: string[]; vacancyId?: string; query?: string }>().catch(() => null);
  const ids = [...new Set(Array.isArray(body?.userIds) ? body.userIds.filter((id) => typeof id === "string") : [])];
  if (ids.length < 2 || ids.length > 4) {
    return c.json<ApiResponse>({ success: false, error: "Pick 2 to 4 candidates" }, 400);
  }
  const rows = await db.user.findMany({ where: { id: { in: ids }, ...visibleUser } });
  if (rows.length !== ids.length) return c.json<ApiResponse>({ success: false, error: "User not found" }, 404);

  const role = await resolveRole(body?.vacancyId, body?.query);
  const ordered = ids.map((id) => rows.find((r) => r.id === id)!);
  const key = cacheKey(["compare", plan, language, ordered.map((r) => [r.id, r.updatedAt]), role]);
  return metered<CompareResult>(c, "compare", plan, key, () =>
    compareCandidates(ordered.map((r) => toUser(r)), role, { plan, language }),
  );
});

// POST /api/ai/vacancy-draft { brief } — Max: vacancy post from a rough brief
aiRoutes.post("/vacancy-draft", async (c) => {
  const { plan, language } = await getAiViewer(c.get("userId"));
  const locked = requireFeature(c, plan, "vacancyWriter");
  if (locked) return locked;
  if (!isAiEnabled(c)) return aiUnavailable(c);

  const body = await c.req.json<{ brief?: string }>().catch(() => null);
  const brief = body?.brief?.trim();
  if (!brief || brief.length < 10) {
    return c.json<ApiResponse>({ success: false, error: "Describe the role in a sentence or two" }, 400);
  }
  const key = cacheKey(["draft", plan, language, brief]);
  return metered<VacancyDraft>(c, "vacancyDraft", plan, key, () =>
    draftVacancy(brief.slice(0, 3000), { plan, language }),
  );
});

// POST /api/ai/profile-review — any plan: how the viewer's own profile reads to recruiters
aiRoutes.post("/profile-review", async (c) => {
  if (!isAiEnabled(c)) return aiUnavailable(c);
  const userId = c.get("userId");
  const { plan, language } = await getAiViewer(userId);
  const row = await db.user.findUnique({ where: { id: userId } });
  if (!row) return c.json<ApiResponse>({ success: false, error: "User not found" }, 404);

  const key = cacheKey(["review", plan, language, row.id, row.updatedAt]);
  return metered<ProfileReview>(c, "profileReview", plan, key, () => reviewProfile(toUser(row), { plan, language }));
});
