import { Hono } from "hono";
import type { ApiResponse, User } from "@cadry/types";
import { db } from "../lib/db.js";
import { toUser } from "../lib/mappers.js";
import { optionalUserId } from "../lib/auth.js";
import { shortlistStagesFor } from "../lib/shortlist.js";
import { recordProfileView } from "./profileViews.js";

export const userRoutes = new Hono();

// GET /api/users/:id — public profile (+ viewer's shortlist stage when logged in)
userRoutes.get("/:id", async (c) => {
  const id = c.req.param("id");
  const row = await db.user.findUnique({ where: { id } });
  const viewerId = optionalUserId(c.req.header("Authorization"));
  const isOwn = viewerId === id;
  // Hidden by moderation: gone for everyone but the owner
  if (!row || (row.hiddenAt && !isOwn)) return c.json<ApiResponse>({ success: false, error: "User not found" }, 404);

  const stages = isOwn ? new Map() : await shortlistStagesFor(viewerId, [id]);
  if (viewerId && !isOwn) {
    void recordProfileView(viewerId, id).catch((err) => console.error("Profile view record failed:", err));
  }

  return c.json<ApiResponse<User>>({
    success: true,
    data: toUser(row, {
      includePrivate: isOwn,
      shortlistStage: viewerId && !isOwn ? (stages.get(id) ?? null) : undefined,
    }),
  });
});
