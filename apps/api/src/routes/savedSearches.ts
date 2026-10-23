import { Hono } from "hono";
import type { ApiResponse, SavedSearch } from "@cadry/types";
import { PLAN_LIMITS } from "@cadry/types";
import { db } from "../lib/db.js";
import { env } from "../lib/env.js";
import { authMiddleware } from "../middleware/auth.js";
import { getUserPlan, planLimitResponse, requireFeature } from "../lib/plans.js";
import { runSavedSearchCheck } from "../lib/savedSearchJob.js";

type AuthEnv = { Variables: { userId: string } };

export const savedSearchRoutes = new Hono<AuthEnv>();
savedSearchRoutes.use("*", authMiddleware);

function toSavedSearch(row: any): SavedSearch {
  return {
    id: row.id,
    query: row.query,
    vacancyId: row.vacancyId ?? null,
    vacancyTitle: row.vacancy?.title ?? null,
    createdAt: row.createdAt.toISOString(),
    lastCheckedAt: row.lastCheckedAt.toISOString(),
    notifiedCount: row.notifiedUserIds.length,
  };
}

// GET /api/saved-searches
savedSearchRoutes.get("/", async (c) => {
  const rows = await db.savedSearch.findMany({
    where: { userId: c.get("userId") },
    include: { vacancy: { select: { title: true } } },
    orderBy: { createdAt: "desc" },
  });
  return c.json<ApiResponse<SavedSearch[]>>({ success: true, data: rows.map(toSavedSearch) });
});

// POST /api/saved-searches { query, vacancyId? } — Pro+: get new matches in the bot chat
savedSearchRoutes.post("/", async (c) => {
  const userId = c.get("userId");
  const plan = await getUserPlan(userId);
  const locked = requireFeature(c, plan, "savedSearches");
  if (locked) return locked;

  const body = await c.req.json<{ query?: string; vacancyId?: string | null }>().catch(() => null);
  const query = body?.query?.trim().slice(0, 300) ?? "";
  const vacancyId = typeof body?.vacancyId === "string" && body.vacancyId ? body.vacancyId : null;
  if (!query && !vacancyId) return c.json<ApiResponse>({ success: false, error: "query is required" }, 400);
  if (vacancyId && !(await db.vacancy.findUnique({ where: { id: vacancyId }, select: { id: true } }))) {
    return c.json<ApiResponse>({ success: false, error: "Vacancy not found" }, 404);
  }

  if ((await db.savedSearch.count({ where: { userId } })) >= PLAN_LIMITS[plan].savedSearches) {
    return planLimitResponse(c, "Saved search limit reached for your plan");
  }

  // Starts from now: only people who join or update their profile later are reported
  const row = await db.savedSearch.create({
    data: { userId, query, vacancyId },
    include: { vacancy: { select: { title: true } } },
  });
  return c.json<ApiResponse<SavedSearch>>({ success: true, data: toSavedSearch(row) }, 201);
});

// DELETE /api/saved-searches/:id
savedSearchRoutes.delete("/:id", async (c) => {
  await db.savedSearch.deleteMany({ where: { id: c.req.param("id"), userId: c.get("userId") } });
  return c.json<ApiResponse<null>>({ success: true, data: null });
});

// POST /api/saved-searches/dev-run — run the hourly check now (dev only)
savedSearchRoutes.post("/dev-run", async (c) => {
  if (!env.allowUnsignedInitData) return c.json<ApiResponse>({ success: false, error: "Not found" }, 404);
  return c.json<ApiResponse<{ checked: number; notified: number }>>({ success: true, data: await runSavedSearchCheck() });
});
