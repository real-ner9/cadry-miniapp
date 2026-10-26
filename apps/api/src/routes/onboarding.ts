import { Hono } from "hono";
import type { ApiResponse, User } from "@cadry/types";
import { db } from "../lib/db.js";
import { env } from "../lib/env.js";
import { authMiddleware } from "../middleware/auth.js";
import { toUser } from "../lib/mappers.js";
import { pickProfileFields } from "../lib/profileFields.js";
import { getBot, sendVideoNoteRequest } from "../bot/bot.js";
import { rateLimit } from "../lib/rateLimit.js";
import { mediaUrl } from "../lib/s3.js";

type AuthEnv = { Variables: { userId: string } };

export const onboardingRoutes = new Hono<AuthEnv>();
onboardingRoutes.use("*", authMiddleware);

// POST /api/onboarding/request-video-note — bot DMs the user instructions
// Keyed by user (auth runs first), not by IP — one bot DM per user per 10 s is plenty
onboardingRoutes.post("/request-video-note", rateLimit({ windowMs: 60_000, maxRequests: 6, keyExtractor: (c) => c.get("userId") ?? "anon" }), async (c) => {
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

  return c.json<ApiResponse<User>>({ success: true, data: toUser(updated, { includePrivate: true }) });
});

// ── Dev-only shortcuts (ALLOW_UNSIGNED_INIT_DATA=true) ─────────────────────
// Let the browser + e2e tests walk the whole flow without Telegram. The
// sample media is uploaded by `npx tsx scripts/seedDevMedia.ts`.

const SAMPLE_VIDEO = mediaUrl("samples/dev-video-note.mp4");
const SAMPLE_THUMB = mediaUrl("samples/dev-video-note.jpg");

// POST /api/onboarding/dev-verify — pretend the bot received a video note
onboardingRoutes.post("/dev-verify", async (c) => {
  if (!env.allowUnsignedInitData) return c.json<ApiResponse>({ success: false, error: "Not found" }, 404);
  const updated = await db.user.update({
    where: { id: c.get("userId") },
    data: {
      verifiedAt: new Date(),
      videoNoteUrl: SAMPLE_VIDEO,
      videoNoteThumbUrl: SAMPLE_THUMB,
      videoNoteDuration: 6,
    },
  });
  return c.json<ApiResponse<User>>({ success: true, data: toUser(updated, { includePrivate: true }) });
});

// POST /api/onboarding/dev-reset — back to a brand-new free account (keeps vacancies/shortlist)
onboardingRoutes.post("/dev-reset", async (c) => {
  if (!env.allowUnsignedInitData) return c.json<ApiResponse>({ success: false, error: "Not found" }, 404);
  const updated = await db.user.update({
    where: { id: c.get("userId") },
    data: {
      onboarded: false,
      verifiedAt: null,
      videoNoteUrl: null,
      videoNoteThumbUrl: null,
      videoNoteDuration: null,
      resumeUrl: null,
      resumeText: null,
      plan: "free",
      planUntil: null,
      consentAt: null,
      consentVersion: null,
    },
  });
  await db.aiUsage.deleteMany({ where: { userId: updated.id } });
  await db.savedSearch.deleteMany({ where: { userId: updated.id } });
  return c.json<ApiResponse<User>>({ success: true, data: toUser(updated, { includePrivate: true }) });
});
