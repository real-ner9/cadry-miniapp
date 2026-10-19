import { Hono } from "hono";
import type { ApiResponse, User } from "@cadry/types";
import { db } from "../lib/db.js";
import { env } from "../lib/env.js";
import { authMiddleware } from "../middleware/auth.js";
import { toUser } from "../lib/mappers.js";
import { pickProfileFields } from "../lib/profileFields.js";
import { getEmbeddingStore } from "../lib/embeddings/index.js";
import { getBot, sendVideoNoteRequest } from "../bot/bot.js";
import { rateLimit } from "../lib/rateLimit.js";

type AuthEnv = { Variables: { userId: string } };

export const onboardingRoutes = new Hono<AuthEnv>();
onboardingRoutes.use("*", authMiddleware);

// POST /api/onboarding/request-video-note — bot DMs the user instructions
onboardingRoutes.post("/request-video-note", rateLimit({ windowMs: 60_000, maxRequests: 5 }), async (c) => {
  const user = await db.user.findUnique({ where: { id: c.get("userId") } });
  if (!user) return c.json<ApiResponse>({ success: false, error: "User not found" }, 404);
  if (!getBot()) return c.json<ApiResponse>({ success: false, error: "bot_unavailable" }, 503);

  try {
    await sendVideoNoteRequest(user);
  } catch (err) {
    // Typically 403: the user never started the bot, so it can't DM them
    console.error("[onboarding] sendVideoNoteRequest failed:", err);
  }

  return c.json<ApiResponse<{ botUrl: string | null }>>({
    success: true,
    data: { botUrl: env.botUsername ? `https://t.me/${env.botUsername}` : null },
  });
});

// POST /api/onboarding/complete — save the mini form and mark onboarded
onboardingRoutes.post("/complete", async (c) => {
  const userId = c.get("userId");
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) return c.json<ApiResponse>({ success: false, error: "User not found" }, 404);
  if (!user.verifiedAt) {
    return c.json<ApiResponse>({ success: false, error: "video_note_required" }, 400);
  }

  const body = await c.req.json().catch(() => ({}));
  const fields = pickProfileFields(body);
  const name = fields.name ?? user.name ?? "";
  const title = fields.title ?? user.title;
  if (!name.trim() || !title.trim()) {
    return c.json<ApiResponse>({ success: false, error: "profile_incomplete" }, 400);
  }

  const updated = await db.user.update({
    where: { id: userId },
    data: { ...fields, name, title, onboarded: true },
  });

  const store = getEmbeddingStore();
  if (store) {
    store.upsert("user", updated.id, updated).catch((err) => console.error("User embedding upsert error:", err));
  }

  return c.json<ApiResponse<User>>({ success: true, data: toUser(updated, { includePrivate: true }) });
});

// POST /api/onboarding/dev-verify — dev only: fake a received video note so the
// flow can be exercised in a plain browser without Telegram.
onboardingRoutes.post("/dev-verify", async (c) => {
  if (!env.allowUnsignedInitData) return c.json<ApiResponse>({ success: false, error: "Not found" }, 404);
  const updated = await db.user.update({
    where: { id: c.get("userId") },
    data: {
      verifiedAt: new Date(),
      videoNoteUrl: "https://videos.pexels.com/video-files/3255275/3255275-sd_640_360_25fps.mp4",
      videoNoteThumbUrl: "https://images.pexels.com/videos/3255275/free-video-3255275.jpg?auto=compress&cs=tinysrgb&w=400",
      videoNoteDuration: 42,
    },
  });
  return c.json<ApiResponse<User>>({ success: true, data: toUser(updated, { includePrivate: true }) });
});
