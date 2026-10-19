import { Hono, type Context } from "hono";
import { webhookCallback } from "grammy";
import { env } from "../lib/env.js";
import { getBot } from "../bot/bot.js";

export const telegramRoutes = new Hono();

type WebhookHandler = (c: Context) => Promise<Response>;
let handler: WebhookHandler | null = null;

// POST /api/telegram/webhook — Telegram → bot updates (webhook mode only)
telegramRoutes.post("/webhook", async (c) => {
  const bot = getBot();
  if (!bot || env.botMode !== "webhook") return c.json({ success: false, error: "Not found" }, 404);
  if (!handler) {
    handler = webhookCallback(bot, "hono", {
      secretToken: env.webhookSecret ?? undefined,
    }) as unknown as WebhookHandler;
  }
  try {
    return await handler(c);
  } catch (err) {
    console.error("[bot] webhook error:", err);
    return c.body(null, 200);
  }
});
