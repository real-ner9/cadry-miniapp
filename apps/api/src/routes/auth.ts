import { Hono } from "hono";
import type { ApiResponse, AuthResponse, TelegramAuthPayload, User } from "@cadry/types";
import { db } from "../lib/db.js";
import { env } from "../lib/env.js";
import { signToken } from "../lib/auth.js";
import { parseInitData, verifyInitData } from "../lib/telegramInitData.js";
import { authMiddleware } from "../middleware/auth.js";
import { normalizeLanguage, toUser } from "../lib/mappers.js";
import { rateLimit } from "../lib/rateLimit.js";

type AuthEnv = { Variables: { userId: string } };

export const authRoutes = new Hono<AuthEnv>();

// POST /api/auth/telegram — exchange Telegram initData for a JWT
// Per-IP limit must survive carrier-grade NAT (many Telegram users share one
// IP); in dev the browser + test suites hammer it from localhost, so lift it.
const authLimit = rateLimit({ windowMs: 60_000, maxRequests: env.allowUnsignedInitData ? 10_000 : 120 });

authRoutes.post("/telegram", authLimit, async (c) => {
  const { initData } = await c.req.json<TelegramAuthPayload>().catch(() => ({ initData: "" }));
  if (!initData || typeof initData !== "string") {
    return c.json<ApiResponse>({ success: false, error: "initData is required" }, 400);
  }

  const verified = env.botToken ? verifyInitData(initData, env.botToken) : false;
  if (!verified && !env.allowUnsignedInitData) {
    return c.json<ApiResponse>({ success: false, error: "Invalid Telegram init data" }, 401);
  }

  const parsed = parseInitData(initData);
  if (!parsed?.user) {
    return c.json<ApiResponse>({ success: false, error: "initData has no user" }, 400);
  }
  const tg = parsed.user;
  const telegramId = BigInt(tg.id);
  const language = normalizeLanguage(tg.language_code);
  const tgFields = {
    tgUsername: tg.username ?? null,
    tgFirstName: tg.first_name,
    tgLastName: tg.last_name ?? null,
    tgPhotoUrl: tg.photo_url ?? null,
  };

  const existing = await db.user.findUnique({ where: { telegramId } });
  const user = existing
    ? await db.user.update({
        where: { id: existing.id },
        data: { ...tgFields, ...(existing.languageManual ? {} : { language }) },
      })
    : await db.user.create({
        data: {
          telegramId,
          ...tgFields,
          language,
          name: [tg.first_name, tg.last_name].filter(Boolean).join(" "),
          thumbnailUrl: tg.photo_url ?? null,
        },
      });

  return c.json<ApiResponse<AuthResponse>>({
    success: true,
    data: { token: signToken(user.id), user: toUser(user, { includePrivate: true }) },
  });
});

// GET /api/auth/me — protected
authRoutes.get("/me", authMiddleware, async (c) => {
  const user = await db.user.findUnique({ where: { id: c.get("userId") } });
  if (!user) return c.json<ApiResponse>({ success: false, error: "User not found" }, 404);
  return c.json<ApiResponse<User>>({ success: true, data: toUser(user, { includePrivate: true }) });
});
