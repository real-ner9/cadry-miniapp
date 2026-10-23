import { Bot, GrammyError, HttpError, InlineKeyboard } from "grammy";
import type { Language } from "@cadry/types";
import { db } from "../lib/db.js";
import { env } from "../lib/env.js";
import { uploadToS3 } from "../lib/s3.js";
import { normalizeLanguage } from "../lib/mappers.js";
import { botMessages } from "./messages.js";

let bot: Bot | null = null;

export function getBot(): Bot | null {
  return bot;
}

/** Inline keyboard with a web_app button. Telegram only accepts https URLs. */
function openAppKeyboard(lang: Language, label: "openApp" | "backToApp") {
  if (!env.webAppUrl?.startsWith("https://")) return undefined;
  return new InlineKeyboard().webApp(botMessages[lang][label], env.webAppUrl);
}

async function downloadTelegramFile(b: Bot, fileId: string): Promise<Buffer> {
  const file = await b.api.getFile(fileId);
  if (!file.file_path) throw new Error(`Telegram returned no file_path for ${fileId}`);
  const res = await fetch(`https://api.telegram.org/file/bot${b.token}/${file.file_path}`);
  if (!res.ok) throw new Error(`Telegram file download failed: ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

export function createBot(token: string): Bot {
  const b = new Bot(token);

  b.command("start", async (ctx) => {
    const lang = normalizeLanguage(ctx.from?.language_code);
    await ctx.reply(botMessages[lang].welcome, { reply_markup: openAppKeyboard(lang, "openApp") });
  });

  b.on("message:video_note", async (ctx) => {
    const user = await db.user.findUnique({ where: { telegramId: BigInt(ctx.from.id) } });
    const lang: Language = user ? (user.language as Language) : normalizeLanguage(ctx.from.language_code);
    const m = botMessages[lang];

    if (!user) {
      await ctx.reply(m.needApp, { reply_markup: openAppKeyboard(lang, "openApp") });
      return;
    }

    const note = ctx.msg.video_note;
    const stamp = Date.now();
    try {
      const video = await downloadTelegramFile(b, note.file_id);
      const videoNoteUrl = await uploadToS3(video, `video-notes/${user.id}-${stamp}.mp4`, "video/mp4");

      let videoNoteThumbUrl: string | null = null;
      if (note.thumbnail) {
        try {
          const thumb = await downloadTelegramFile(b, note.thumbnail.file_id);
          videoNoteThumbUrl = await uploadToS3(thumb, `video-notes/${user.id}-${stamp}.jpg`, "image/jpeg");
        } catch (err) {
          console.error("[bot] thumbnail download failed:", err);
        }
      }

      await db.user.update({
        where: { id: user.id },
        data: {
          videoNoteUrl,
          videoNoteThumbUrl,
          videoNoteDuration: note.duration,
          verifiedAt: new Date(),
          // First video note doubles as the avatar until the user uploads one
          thumbnailUrl: user.thumbnailUrl ?? videoNoteThumbUrl,
        },
      });

      await ctx.reply(m.videoNoteSaved, { reply_markup: openAppKeyboard(lang, "backToApp") });
    } catch (err) {
      console.error("[bot] video note processing failed:", err);
      await ctx.reply(m.processingFailed);
    }
  });

  b.on("message:video", async (ctx) => {
    const lang = normalizeLanguage(ctx.from.language_code);
    await ctx.reply(botMessages[lang].notVideoNote);
  });

  b.on("message", async (ctx) => {
    const lang = normalizeLanguage(ctx.from.language_code);
    await ctx.reply(botMessages[lang].fallback, { reply_markup: openAppKeyboard(lang, "openApp") });
  });

  b.catch((err) => {
    const e = err.error;
    if (e instanceof GrammyError) console.error("[bot] request error:", e.description);
    else if (e instanceof HttpError) console.error("[bot] could not contact Telegram:", e);
    else console.error("[bot] unknown error:", e);
  });

  return b;
}

export async function startBot(): Promise<void> {
  if (!env.botToken) {
    console.warn("[bot] TELEGRAM_BOT_TOKEN not set — bot disabled");
    return;
  }
  bot = createBot(env.botToken);
  await bot.init();

  // The chat's menu button opens the mini app at this environment's WEBAPP_URL,
  // so every bot points at its own deployment without a BotFather step.
  if (env.webAppUrl) {
    await bot.api
      .setChatMenuButton({ menu_button: { type: "web_app", text: "Cadry", web_app: { url: env.webAppUrl } } })
      .catch((err) => console.error("[bot] could not set the menu button:", err));
  }

  if (env.botMode === "polling") {
    await bot.api.deleteWebhook({ drop_pending_updates: false });
    // start() resolves only when the bot stops — don't await it
    void bot.start({
      onStart: (me) => console.log(`[bot] @${me.username} polling`),
    });
  } else {
    await bot.api.setWebhook(env.webhookUrl!, { secret_token: env.webhookSecret! });
    console.log(`[bot] @${bot.botInfo.username} webhook → ${env.webhookUrl}`);
  }
}

export async function stopBot(): Promise<void> {
  if (bot && env.botMode === "polling") await bot.stop();
  bot = null;
}

/** Ask the user (in their language) to record a video note in the bot chat. */
export async function sendVideoNoteRequest(user: { telegramId: bigint; language: string }): Promise<void> {
  if (!bot) throw new Error("bot_unavailable");
  const lang = user.language === "ru" ? "ru" : "en";
  await bot.api.sendMessage(Number(user.telegramId), botMessages[lang].requestVideoNote, {
    reply_markup: openAppKeyboard(lang, "openApp"),
  });
}
