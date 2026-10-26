import { Bot, GrammyError, HttpError, InlineKeyboard } from "grammy";
import type { Language } from "@cadry/types";
import { db } from "../lib/db.js";
import { env } from "../lib/env.js";
import { uploadToS3 } from "../lib/s3.js";
import { normalizeLanguage } from "../lib/mappers.js";
import {
  SUBSCRIPTION_PERIOD_SECONDS,
  applyPayment,
  cancelOtherSubscriptions,
  decodeInvoicePayload,
  encodeInvoicePayload,
  isValidCharge,
} from "../lib/billing.js";
import { PLAN_LIMITS } from "@cadry/types";
import type { ReportReason, ReportTarget } from "@cadry/types";
import { resolveReports } from "../lib/moderation.js";
import { findActiveInterview, saveAnswer, submitInterview } from "../lib/interview.js";
import { isAiEnabled } from "../lib/ai/client.js";
import { upsertTelegramUser } from "../lib/telegramUser.js";
import { WEB_LOGIN_TTL_MS } from "../routes/webAuth.js";
import { botMessages } from "./messages.js";

let bot: Bot | null = null;

export function getBot(): Bot | null {
  return bot;
}

type ButtonLabel = "openApp" | "backToApp" | "openApplicants" | "openSearch";

/** Inline keyboard with a web_app button, optionally deep-linked to a path. Telegram only accepts https URLs. */
function openAppKeyboard(lang: Language, label: ButtonLabel, path = "") {
  if (!env.webAppUrl?.startsWith("https://")) return undefined;
  return new InlineKeyboard().webApp(botMessages[lang][label], env.webAppUrl.replace(/\/$/, "") + path);
}

/** Public URL of a legal page; the pages are reachable without signing in */
export function legalUrl(page: "privacy" | "terms"): string | null {
  return env.webAppUrl ? `${env.webAppUrl.replace(/\/$/, "")}/legal/${page}` : null;
}

/** A web login that is still waiting for confirmation */
async function findOpenWebLogin(id: string) {
  const login = await db.webLogin.findUnique({ where: { id } });
  if (!login || login.confirmedAt || login.createdAt.getTime() < Date.now() - WEB_LOGIN_TTL_MS) return null;
  return login;
}

function formatDate(date: Date, lang: Language): string {
  return date.toLocaleDateString(lang === "ru" ? "ru-RU" : "en-GB", { day: "numeric", month: "long", year: "numeric" });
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
    // t.me/<bot>?start=login_<id> from the web workspace: ask before signing the browser in
    const loginId = /^login_([A-Za-z0-9_-]{20,40})$/.exec(ctx.match)?.[1];
    if (loginId) {
      const login = await findOpenWebLogin(loginId);
      if (!login) {
        await ctx.reply(botMessages[lang].webLoginExpired);
        return;
      }
      await ctx.reply(botMessages[lang].webLoginConfirm, {
        reply_markup: new InlineKeyboard().text(botMessages[lang].webLoginButton, `wl:${loginId}`),
      });
      return;
    }
    await ctx.reply(botMessages[lang].welcome, { reply_markup: openAppKeyboard(lang, "openApp") });
  });

  b.callbackQuery(/^wl:([A-Za-z0-9_-]{20,40})$/, async (ctx) => {
    const lang = normalizeLanguage(ctx.from.language_code);
    const login = await findOpenWebLogin(ctx.match[1]);
    if (!login) {
      await ctx.answerCallbackQuery();
      await ctx.editMessageText(botMessages[lang].webLoginExpired).catch(() => {});
      return;
    }
    const user = await upsertTelegramUser(ctx.from);
    await db.webLogin.update({ where: { id: login.id }, data: { userId: user.id, confirmedAt: new Date() } });
    await ctx.answerCallbackQuery();
    await ctx.editMessageText(botMessages[lang].webLoginDone).catch(() => {});
  });

  // Telegram requires bots that sell digital goods to answer /paysupport
  b.command(["paysupport", "support"], async (ctx) => {
    const lang = normalizeLanguage(ctx.from?.language_code);
    await ctx.reply(botMessages[lang].paySupport(env.supportContact));
  });

  b.command(["privacy", "terms"], async (ctx) => {
    const lang = normalizeLanguage(ctx.from?.language_code);
    const privacy = legalUrl("privacy");
    const terms = legalUrl("terms");
    if (!privacy || !terms) return;
    await ctx.reply(botMessages[lang].legal(privacy, terms), { link_preview_options: { is_disabled: true } });
  });

  // Stop answering a vacancy's questions; the unfinished application is dropped
  b.command("cancel", async (ctx) => {
    const user = await db.user.findUnique({ where: { telegramId: BigInt(ctx.from!.id) }, select: { id: true, language: true } });
    const m = botMessages[(user?.language as Language) ?? normalizeLanguage(ctx.from?.language_code)];
    const interview = user ? await findActiveInterview(user.id) : null;
    if (!interview) {
      await ctx.reply(m.nothingToCancel);
      return;
    }
    await db.vacancyApplication.delete({ where: { id: interview.id } });
    await ctx.reply(m.interviewCancelled(interview.vacancy.title));
  });

  // Moderator decisions on reports: mod:<h|k>:<u|v>:<id>
  b.callbackQuery(/^mod:([hk]):([uv]):(.+)$/, async (ctx) => {
    if (!env.moderatorIds.includes(String(ctx.from.id))) {
      await ctx.answerCallbackQuery();
      return;
    }
    const [, action, kind, id] = ctx.match;
    const type: ReportTarget = kind === "u" ? "user" : "vacancy";
    const hide = action === "h";
    const { changed } = await resolveReports(type, id, hide);
    const moderator = await db.user.findUnique({ where: { telegramId: BigInt(ctx.from.id) }, select: { language: true } });
    const m = botMessages[(moderator?.language as Language) ?? normalizeLanguage(ctx.from.language_code)];
    await ctx.answerCallbackQuery({ text: hide ? m.modHidden : m.modKept });
    await ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => {});
    if (hide && changed) await notifyHiddenOwner(type, id, ctx.api);
  });

  b.on("pre_checkout_query", async (ctx) => {
    const q = ctx.preCheckoutQuery;
    const payload = decodeInvoicePayload(q.invoice_payload);
    const user = payload
      ? await db.user.findUnique({ where: { id: payload.userId }, select: { telegramId: true } })
      : null;
    const ok =
      !!payload && !!user && user.telegramId === BigInt(q.from.id) && isValidCharge(payload.plan, q.currency, q.total_amount);
    if (ok) await ctx.answerPreCheckoutQuery(true);
    else await ctx.answerPreCheckoutQuery(false, { error_message: "This invoice is no longer valid, please open the plans page again." });
  });

  b.on("message:successful_payment", async (ctx) => {
    const p = ctx.msg.successful_payment;
    const payload = decodeInvoicePayload(p.invoice_payload);
    if (!payload) {
      console.error("[bot] payment with unknown payload", p.telegram_payment_charge_id);
      return;
    }
    const user = await db.user.findUnique({ where: { id: payload.userId }, select: { telegramId: true, language: true } });
    if (!user) return;
    const lang: Language = user.language === "ru" ? "ru" : "en";

    const result = await applyPayment({
      userId: payload.userId,
      plan: payload.plan,
      stars: p.total_amount,
      chargeId: p.telegram_payment_charge_id,
      recurring: !!p.subscription_expiration_date,
      subscriptionExpiresAt: p.subscription_expiration_date,
    });
    if (!result.applied) return;

    if (result.previousPlan !== "free" && result.previousPlan !== payload.plan) {
      await cancelOtherSubscriptions(b, user.telegramId, payload.userId, payload.plan);
    }
    const planName = payload.plan === "pro" ? "Pro" : "Max";
    const until = formatDate(result.planUntil, lang);
    const text = p.is_recurring && !p.is_first_recurring
      ? botMessages[lang].planRenewed(planName, until)
      : botMessages[lang].planActivated(planName, until);
    await ctx.reply(text, { reply_markup: openAppKeyboard(lang, "backToApp") });
  });

  b.on("message:video_note", async (ctx) => {
    const user = await db.user.findUnique({ where: { telegramId: BigInt(ctx.from.id) } });
    const lang: Language = user ? (user.language as Language) : normalizeLanguage(ctx.from.language_code);
    const m = botMessages[lang];

    if (!user) {
      await ctx.reply(m.needApp, { reply_markup: openAppKeyboard(lang, "openApp") });
      return;
    }
    // A face is personal data: store it only after the user accepted the policy
    if (!user.consentAt) {
      await ctx.reply(m.needConsent, { reply_markup: openAppKeyboard(lang, "openApp") });
      return;
    }

    const note = ctx.msg.video_note;
    const stamp = Date.now();

    // While a vacancy's questions are open, a video note is the next answer
    const interview = await findActiveInterview(user.id);
    if (interview) {
      try {
        const questions = interview.vacancy.questions;
        const answered = new Set(interview.answers.map((a) => a.questionIndex));
        const index = questions.findIndex((_, i) => !answered.has(i));
        const video = await downloadTelegramFile(b, note.file_id);
        const videoUrl = await uploadToS3(video, `answers/${user.id}-${stamp}.mp4`, "video/mp4");
        let thumbUrl: string | null = null;
        if (note.thumbnail) {
          const thumb = await downloadTelegramFile(b, note.thumbnail.file_id).catch(() => null);
          if (thumb) thumbUrl = await uploadToS3(thumb, `answers/${user.id}-${stamp}.jpg`, "image/jpeg");
        }
        const next = await saveAnswer(interview.id, index, questions.length, { videoUrl, thumbUrl, duration: note.duration });
        if (next !== null) {
          await ctx.reply(m.interviewQuestion(interview.vacancy.title, next + 1, questions.length, questions[next]));
          return;
        }
        await ctx.reply(m.interviewDone(interview.vacancy.title), { reply_markup: openAppKeyboard(lang, "backToApp") });
        // Transcription, scoring and the owner's message take a few seconds; the candidate is done
        void submitInterview(interview.id, isAiEnabled()).catch((err) => console.error("[bot] interview submit failed:", err));
      } catch (err) {
        console.error("[bot] interview answer failed:", err);
        await ctx.reply(m.processingFailed);
      }
      return;
    }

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
    if (ctx.msg.successful_payment) return;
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
  await setBotCommands(bot).catch((err) => console.error("[bot] could not set the commands:", err));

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

/** The command list in both languages, so a fresh bot needs no BotFather setup */
async function setBotCommands(b: Bot): Promise<void> {
  for (const lang of ["en", "ru"] as const) {
    const c = botMessages[lang].commands;
    await b.api.setMyCommands(
      [
        { command: "start", description: c.start },
        { command: "privacy", description: c.privacy },
        { command: "paysupport", description: c.paysupport },
        { command: "cancel", description: c.cancel },
      ],
      lang === "en" ? {} : { language_code: lang },
    );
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

/** Stars invoice link for a 30-day auto-renewing plan, opened from the mini app. */
export async function createPlanInvoice(user: { id: string; language: string }, plan: "pro" | "max"): Promise<string> {
  if (!bot) throw new Error("bot_unavailable");
  const lang = user.language === "ru" ? "ru" : "en";
  const m = botMessages[lang];
  const stars = PLAN_LIMITS[plan].priceStars;
  return bot.api.createInvoiceLink(
    m.invoiceTitle[plan],
    m.invoiceDescription[plan],
    encodeInvoicePayload(user.id, plan),
    "", // Stars need no payment provider
    "XTR",
    [{ label: m.invoiceTitle[plan], amount: stars }],
    { subscription_period: SUBSCRIPTION_PERIOD_SECONDS },
  );
}

/**
 * Message a user from the bot, with a button into the app. Best effort:
 * people who never started the bot or blocked it just don't get it.
 */
export async function notifyUser(
  user: { telegramId: bigint; language: string },
  text: (lang: Language) => string,
  button?: { label: "openApplicants" | "openSearch" | "openApp"; path: string },
  // Handlers pass their own bot's api; everyone else uses the running bot
  api: Bot["api"] | undefined = bot?.api,
): Promise<void> {
  if (!api) return;
  const lang: Language = user.language === "ru" ? "ru" : "en";
  try {
    await api.sendMessage(Number(user.telegramId), text(lang), {
      reply_markup: button ? openAppKeyboard(lang, button.label, button.path) : undefined,
      link_preview_options: { is_disabled: true },
    });
  } catch (err) {
    // 403: blocked the bot; 400: chat not found (never started it, or seeded test users)
    if (err instanceof GrammyError && (err.error_code === 403 || err.error_code === 400)) return;
    console.error("[bot] notify failed:", err);
  }
}

/** Tell the owner that moderation hid their profile or vacancy */
async function notifyHiddenOwner(type: ReportTarget, id: string, api = bot?.api): Promise<void> {
  if (type === "user") {
    const user = await db.user.findUnique({ where: { id }, select: { telegramId: true, language: true } });
    if (user) await notifyUser(user, (lang) => botMessages[lang].profileHidden(env.supportContact), undefined, api);
    return;
  }
  const vacancy = await db.vacancy.findUnique({
    where: { id },
    select: { title: true, user: { select: { telegramId: true, language: true } } },
  });
  if (vacancy) {
    await notifyUser(vacancy.user, (lang) => botMessages[lang].vacancyHidden(vacancy.title, env.supportContact), undefined, api);
  }
}

/**
 * Send a new report to every moderator with Open / Hide / Keep buttons.
 * A report that auto-hid its target also tells the owner right away.
 */
export async function notifyModerators(report: {
  targetType: ReportTarget;
  targetId: string;
  reason: ReportReason;
  comment: string | null;
  openReports: number;
  autoHidden: boolean;
}): Promise<void> {
  if (report.autoHidden) await notifyHiddenOwner(report.targetType, report.targetId);
  if (!bot || env.moderatorIds.length === 0) return;

  const kind = report.targetType === "user" ? "u" : "v";
  const target =
    report.targetType === "user"
      ? await db.user.findUnique({ where: { id: report.targetId }, select: { name: true, tgUsername: true } })
      : await db.vacancy.findUnique({ where: { id: report.targetId }, select: { title: true } });
  if (!target) return;

  const moderators = await db.user.findMany({
    where: { telegramId: { in: env.moderatorIds.map((id) => BigInt(id)) } },
    select: { telegramId: true, language: true },
  });
  const langOf = new Map(moderators.map((m) => [String(m.telegramId), m.language as Language]));

  for (const modId of env.moderatorIds) {
    const lang: Language = langOf.get(modId) ?? "ru";
    const m = botMessages[lang];
    const what =
      "title" in target
        ? m.modTargetVacancy(target.title)
        : m.modTargetUser([target.name, target.tgUsername && `@${target.tgUsername}`].filter(Boolean).join(" ") || report.targetId);
    const keyboard = new InlineKeyboard();
    if (env.webAppUrl?.startsWith("https://")) {
      const path = report.targetType === "user" ? `/user/${report.targetId}` : `/vacancy/${report.targetId}`;
      keyboard.webApp(m.modOpen, env.webAppUrl.replace(/\/$/, "") + path).row();
    }
    keyboard.text(m.modHide, `mod:h:${kind}:${report.targetId}`).text(m.modKeep, `mod:k:${kind}:${report.targetId}`);
    try {
      await bot.api.sendMessage(
        Number(modId),
        m.modReport(what, m.modReasons[report.reason], report.comment, report.openReports, report.autoHidden),
        { reply_markup: keyboard },
      );
    } catch (err) {
      console.error("[bot] could not notify moderator", modId, err);
    }
  }
}

/** Ask one of a vacancy's questions in the candidate's bot chat (n is 0-based) */
export async function sendInterviewQuestion(
  user: { telegramId: bigint; language: string },
  vacancyTitle: string,
  questions: string[],
  n: number,
): Promise<void> {
  if (!bot) return;
  const lang: Language = user.language === "ru" ? "ru" : "en";
  await bot.api.sendMessage(
    Number(user.telegramId),
    botMessages[lang].interviewQuestion(vacancyTitle, n + 1, questions.length, questions[n]),
  );
}
