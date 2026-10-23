import { Hono } from "hono";
import type { ApiResponse, ProfileViewsSummary } from "@cadry/types";
import { planHas } from "@cadry/types";
import { db } from "../lib/db.js";
import { authMiddleware } from "../middleware/auth.js";
import { getUserPlan } from "../lib/plans.js";

type AuthEnv = { Variables: { userId: string } };

export const profileViewRoutes = new Hono<AuthEnv>();
profileViewRoutes.use("*", authMiddleware);

const DAY_MS = 24 * 60 * 60 * 1000;

/** Remember that `viewerId` opened `viewedId`'s profile (one row per pair, latest time wins). */
export async function recordProfileView(viewerId: string, viewedId: string): Promise<void> {
  await db.profileView.upsert({
    where: { viewerId_viewedId: { viewerId, viewedId } },
    create: { viewerId, viewedId },
    update: { viewedAt: new Date() },
  });
}

// GET /api/me/views — how many recruiters looked at me; who, on plans with profileViewers
profileViewRoutes.get("/", async (c) => {
  const userId = c.get("userId");
  const since = new Date(Date.now() - 30 * DAY_MS);
  const plan = await getUserPlan(userId);

  const [views30d, shortlistedBy, viewers] = await Promise.all([
    db.profileView.count({ where: { viewedId: userId, viewedAt: { gte: since } } }),
    db.shortlist.count({ where: { candidateId: userId } }),
    planHas(plan, "profileViewers")
      ? db.profileView.findMany({
          where: { viewedId: userId, viewedAt: { gte: since } },
          include: { viewer: { select: { id: true, name: true, tgUsername: true, title: true, thumbnailUrl: true } } },
          orderBy: { viewedAt: "desc" },
          take: 50,
        })
      : null,
  ]);

  return c.json<ApiResponse<ProfileViewsSummary>>({
    success: true,
    data: {
      views30d,
      shortlistedBy,
      viewers: viewers?.map((v) => ({ ...v.viewer, viewedAt: v.viewedAt.toISOString() })) ?? null,
    },
  });
});
