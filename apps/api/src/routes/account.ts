import { Hono } from "hono";
import { LEGAL_VERSION, type ApiResponse, type User } from "@cadry/types";
import { db } from "../lib/db.js";
import { toUser } from "../lib/mappers.js";
import { authMiddleware } from "../middleware/auth.js";
import { deleteAccount } from "../lib/account.js";
import { cancelAllSubscriptions } from "../lib/billing.js";
import { getBot, notifyUser } from "../bot/bot.js";
import { botMessages } from "../bot/messages.js";

type AuthEnv = { Variables: { userId: string } };

// Mounted at /api/me next to /profile and /views, so auth is per route, not "*"
export const accountRoutes = new Hono<AuthEnv>();

// POST /api/me/consent { version } — accept the current terms + privacy policy
accountRoutes.post("/consent", authMiddleware, async (c) => {
  const body = await c.req.json<{ version?: string }>().catch(() => null);
  // Only the version the client actually showed counts as consent
  if (body?.version !== LEGAL_VERSION) {
    return c.json<ApiResponse>({ success: false, error: "outdated_terms" }, 409);
  }
  const updated = await db.user.update({
    where: { id: c.get("userId") },
    data: { consentAt: new Date(), consentVersion: LEGAL_VERSION },
  });
  return c.json<ApiResponse<User>>({ success: true, data: toUser(updated, { includePrivate: true }) });
});

// DELETE /api/me — delete the account with all its data and files
accountRoutes.delete("/", authMiddleware, async (c) => {
  const userId = c.get("userId");
  const user = await db.user.findUnique({ where: { id: userId }, select: { telegramId: true, language: true } });
  if (!user) return c.json<ApiResponse>({ success: false, error: "User not found" }, 404);

  const bot = getBot();
  if (bot) await cancelAllSubscriptions(bot, user.telegramId, userId);
  await deleteAccount(userId);
  await notifyUser(user, (lang) => botMessages[lang].accountDeleted);

  return c.json<ApiResponse<null>>({ success: true, data: null });
});
