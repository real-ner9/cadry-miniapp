import { randomBytes } from "crypto";
import { Hono } from "hono";
import type { ApiResponse, AuthResponse } from "@cadry/types";
import { db } from "../lib/db.js";
import { env } from "../lib/env.js";
import { signToken } from "../lib/auth.js";
import { toUser } from "../lib/mappers.js";
import { rateLimit } from "../lib/rateLimit.js";

export const webAuthRoutes = new Hono();

/** A login link is good for this long; the bot refuses older ones */
export const WEB_LOGIN_TTL_MS = 10 * 60 * 1000;

const startLimit = rateLimit({ windowMs: 60_000, maxRequests: env.allowUnsignedInitData ? 10_000 : 20 });

// POST /api/auth/web/start — a one-time login link into the bot for the web workspace
webAuthRoutes.post("/start", startLimit, async (c) => {
  if (!env.botUsername) return c.json<ApiResponse>({ success: false, error: "bot_unavailable" }, 503);
  // 24 random bytes: unguessable, and fits Telegram's 64-char start parameter
  const id = randomBytes(24).toString("base64url");
  await db.webLogin.create({ data: { id } });
  // Old links are useless after the TTL; drop them while we're here
  await db.webLogin.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - WEB_LOGIN_TTL_MS) } } });
  return c.json<ApiResponse<{ loginId: string; botUrl: string }>>({
    success: true,
    data: { loginId: id, botUrl: `https://t.me/${env.botUsername}?start=login_${id}` },
  });
});

// GET /api/auth/web/:id — poll: pending until confirmed in the bot, then the session (once)
webAuthRoutes.get("/:id", async (c) => {
  const login = await db.webLogin.findUnique({ where: { id: c.req.param("id") } });
  if (!login || login.createdAt.getTime() < Date.now() - WEB_LOGIN_TTL_MS) {
    return c.json<ApiResponse>({ success: false, error: "login_expired" }, 404);
  }
  if (!login.userId) return c.json<ApiResponse<{ status: "pending" }>>({ success: true, data: { status: "pending" } });

  // One exchange per link: a copied link can't be replayed for a second session
  const { count } = await db.webLogin.deleteMany({ where: { id: login.id } });
  const user = count ? await db.user.findUnique({ where: { id: login.userId } }) : null;
  if (!user) return c.json<ApiResponse>({ success: false, error: "login_expired" }, 404);
  return c.json<ApiResponse<AuthResponse & { status: "confirmed" }>>({
    success: true,
    data: { status: "confirmed", token: signToken(user.id), user: toUser(user, { includePrivate: true }) },
  });
});
