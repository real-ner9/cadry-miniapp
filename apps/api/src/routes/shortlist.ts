import { Hono } from "hono";
import type { ApiResponse, ShortlistEntry, ShortlistUpsertPayload } from "@cadry/types";
import { db } from "../lib/db.js";
import { authMiddleware } from "../middleware/auth.js";
import { toUserSummary, userSummarySelect } from "../lib/mappers.js";
import { isShortlistStage } from "../lib/shortlist.js";
import { PLAN_LIMITS } from "@cadry/types";
import { getUserPlan, planLimitResponse } from "../lib/plans.js";

type AuthEnv = { Variables: { userId: string } };

export const shortlistRoutes = new Hono<AuthEnv>();
shortlistRoutes.use("*", authMiddleware);

function toEntry(row: any): ShortlistEntry {
  return {
    candidateId: row.candidateId,
    stage: row.stage,
    note: row.note ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    user: toUserSummary(row.candidate, row.stage),
  };
}

// GET /api/shortlist?stage=new — viewer's saved candidates
shortlistRoutes.get("/", async (c) => {
  const ownerId = c.get("userId");
  const stage = c.req.query("stage");
  const rows = await db.shortlist.findMany({
    where: { ownerId, candidate: { hiddenAt: null }, ...(isShortlistStage(stage) ? { stage } : {}) },
    include: { candidate: { select: userSummarySelect } },
    orderBy: { updatedAt: "desc" },
  });
  return c.json<ApiResponse<ShortlistEntry[]>>({ success: true, data: rows.map(toEntry) });
});

// PUT /api/shortlist/:userId — add or update (stage, note)
shortlistRoutes.put("/:userId", async (c) => {
  const ownerId = c.get("userId");
  const candidateId = c.req.param("userId");
  if (candidateId === ownerId) {
    return c.json<ApiResponse>({ success: false, error: "Cannot shortlist yourself" }, 400);
  }
  const body = await c.req.json<ShortlistUpsertPayload>().catch(() => ({}) as ShortlistUpsertPayload);
  if (body.stage !== undefined && !isShortlistStage(body.stage)) {
    return c.json<ApiResponse>({ success: false, error: "Invalid stage" }, 400);
  }
  const note =
    body.note === null ? null : typeof body.note === "string" ? body.note.trim().slice(0, 500) || null : undefined;

  const candidate = await db.user.findUnique({ where: { id: candidateId }, select: { id: true } });
  if (!candidate) return c.json<ApiResponse>({ success: false, error: "User not found" }, 404);

  // Only adding counts against the cap; moving an existing entry between stages never does
  const cap = PLAN_LIMITS[await getUserPlan(ownerId)].shortlist;
  if (cap !== null) {
    const exists = await db.shortlist.findUnique({ where: { ownerId_candidateId: { ownerId, candidateId } }, select: { id: true } });
    if (!exists && (await db.shortlist.count({ where: { ownerId } })) >= cap) {
      return planLimitResponse(c, "Shortlist limit reached for your plan");
    }
  }

  const row = await db.shortlist.upsert({
    where: { ownerId_candidateId: { ownerId, candidateId } },
    create: { ownerId, candidateId, stage: body.stage ?? "new", note: note ?? null },
    update: { ...(body.stage ? { stage: body.stage } : {}), ...(note !== undefined ? { note } : {}) },
    include: { candidate: { select: userSummarySelect } },
  });
  return c.json<ApiResponse<ShortlistEntry>>({ success: true, data: toEntry(row) });
});

// DELETE /api/shortlist/:userId
shortlistRoutes.delete("/:userId", async (c) => {
  const ownerId = c.get("userId");
  const candidateId = c.req.param("userId");
  await db.shortlist.deleteMany({ where: { ownerId, candidateId } });
  return c.json<ApiResponse<null>>({ success: true, data: null });
});
