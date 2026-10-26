import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Bot } from "grammy";
import { createBot } from "./bot.js";
import { botMessages } from "./messages.js";
import { db, shutdown } from "../lib/db.js";
import { encodeInvoicePayload } from "../lib/billing.js";
import { downloadFromS3, keyFromMediaUrl } from "../lib/s3.js";
import { env } from "../lib/env.js";
import { startInterview } from "../lib/interview.js";
import { app } from "../app.js";

// Speech-to-text is a paid external call: tests get a fixed transcript
vi.mock("../lib/ai/transcribe.js", () => ({
  isTranscriptionEnabled: () => true,
  transcribe: vi.fn(async () => "I shipped a payments app in React"),
}));
import { LEGAL_VERSION, PLAN_LIMITS } from "@cadry/types";

/**
 * Drives the bot with synthetic Telegram updates. Bot API calls are
 * intercepted at grammY's transformer layer (no network), the file download
 * is served from the bundled sample video, S3 + Postgres are the real dev
 * services. Uses a throwaway Telegram id so seeded users are untouched.
 */
const TG_ID = 900003;
const FAKE_TOKEN = "100:TEST";

type ApiCall = { method: string; payload: Record<string, unknown> };
const calls: ApiCall[] = [];
let bot: Bot;
let sampleVideo: Buffer;
const realFetch = globalThis.fetch;

function stubApi(b: Bot) {
  b.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    if (method === "getFile") {
      const id = String((payload as { file_id: string }).file_id);
      return { ok: true, result: { file_id: id, file_unique_id: id, file_path: `video_notes/${id}.mp4` } } as never;
    }
    if (method === "sendMessage") {
      return { ok: true, result: { message_id: 1, date: 0, chat: { id: TG_ID, type: "private" }, text: "" } } as never;
    }
    return { ok: true, result: true } as never;
  });
}

function update(message: Record<string, unknown>) {
  return {
    update_id: Math.floor(Math.random() * 1e9),
    message: {
      message_id: 1,
      date: Math.floor(Date.now() / 1000),
      chat: { id: TG_ID, type: "private", first_name: "Note" },
      from: { id: TG_ID, is_bot: false, first_name: "Note", language_code: "ru" },
      ...message,
    },
  } as never;
}

const videoNote = {
  video_note: {
    file_id: "vn1",
    file_unique_id: "vn1u",
    length: 384,
    duration: 6,
    thumbnail: { file_id: "th1", file_unique_id: "th1u", width: 384, height: 384 },
  },
};

beforeAll(async () => {
  sampleVideo = await readFile(resolve(import.meta.dirname, "../../prisma/samples/dev-video-note.mp4"));
  bot = createBot(FAKE_TOKEN);
  bot.botInfo = { id: 100, is_bot: true, first_name: "Test", username: "cadry_test_bot" } as never;
  stubApi(bot);
  // Telegram file CDN → bundled sample bytes
  globalThis.fetch = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.startsWith(`https://api.telegram.org/file/bot${FAKE_TOKEN}/`)) {
      return new Response(sampleVideo, { status: 200, headers: { "content-type": "video/mp4" } });
    }
    return realFetch(input as never);
  }) as typeof fetch;
  await db.user.deleteMany({ where: { telegramId: BigInt(TG_ID) } });
});

afterEach(() => {
  calls.length = 0;
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  await db.payment.deleteMany({ where: { telegramChargeId: { startsWith: "test-charge-" } } });
  await db.user.deleteMany({ where: { telegramId: BigInt(TG_ID) } });
  await shutdown();
});

const sent = () => calls.filter((c) => c.method === "sendMessage").map((c) => c.payload);

describe("bot", () => {
  it("/start greets in the user's language with an open-app button", async () => {
    await bot.handleUpdate(update({ text: "/start", entities: [{ type: "bot_command", offset: 0, length: 6 }] }));
    const [msg] = sent();
    expect(msg.text).toBe(botMessages.ru.welcome);
    expect(JSON.stringify(msg.reply_markup)).toContain("web_app");
  });

  it("asks unknown senders to open the app first", async () => {
    await bot.handleUpdate(update(videoNote));
    expect(sent()[0].text).toBe(botMessages.ru.needApp);
    expect(calls.some((c) => c.method === "getFile")).toBe(false);
  });

  it("asks users who haven't accepted the terms to do that first", async () => {
    await db.user.create({ data: { telegramId: BigInt(TG_ID), tgFirstName: "Note", language: "en" } });
    await bot.handleUpdate(update(videoNote));
    expect(sent()[0].text).toBe(botMessages.en.needConsent);
    expect(calls.some((c) => c.method === "getFile")).toBe(false);
    await db.user.deleteMany({ where: { telegramId: BigInt(TG_ID) } });
  });

  it("stores a video note for a known user and sends the back-to-app button", async () => {
    const user = await db.user.create({
      data: {
        telegramId: BigInt(TG_ID),
        tgFirstName: "Note",
        tgUsername: "note_test",
        language: "en",
        consentAt: new Date(),
        consentVersion: LEGAL_VERSION,
      },
    });

    await bot.handleUpdate(update(videoNote));

    const updated = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(updated.verifiedAt).not.toBeNull();
    expect(updated.videoNoteUrl).toMatch(/^\/api\/media\/video-notes\/.*\.mp4$/);
    expect(updated.videoNoteThumbUrl).toMatch(/\.jpg$/);
    expect(updated.videoNoteDuration).toBe(6);
    // first video note doubles as the avatar
    expect(updated.thumbnailUrl).toBe(updated.videoNoteThumbUrl);

    const [msg] = sent();
    expect(msg.text).toBe(botMessages.en.videoNoteSaved);
    expect(JSON.stringify(msg.reply_markup)).toContain(process.env.WEBAPP_URL!);

    // the object really landed in the bucket
    const stored = await downloadFromS3(keyFromMediaUrl(updated.videoNoteUrl!)!);
    expect(stored.equals(sampleVideo)).toBe(true);
  });

  it("explains that a regular video is not a video note", async () => {
    await bot.handleUpdate(
      update({ video: { file_id: "v1", file_unique_id: "v1u", width: 640, height: 480, duration: 5 } }),
    );
    expect(sent()[0].text).toBe(botMessages.ru.notVideoNote);
  });

  it("falls back to a hint with the open-app button for other messages", async () => {
    await bot.handleUpdate(update({ text: "hello" }));
    expect(sent()[0].text).toBe(botMessages.ru.fallback);
  });

  describe("Stars payments", () => {
    const payer = () => db.user.findUniqueOrThrow({ where: { telegramId: BigInt(TG_ID) } });
    const from = { id: TG_ID, is_bot: false, first_name: "Note", language_code: "en" };

    function preCheckout(payload: string, amount: number, currency = "XTR") {
      return {
        update_id: Math.floor(Math.random() * 1e9),
        pre_checkout_query: { id: "pcq1", from, currency, total_amount: amount, invoice_payload: payload },
      } as never;
    }

    function paid(payload: string, chargeId: string, extra: Record<string, unknown> = {}) {
      return update({
        successful_payment: {
          currency: "XTR",
          total_amount: PLAN_LIMITS.pro.priceStars,
          invoice_payload: payload,
          telegram_payment_charge_id: chargeId,
          provider_payment_charge_id: "",
          ...extra,
        },
      });
    }

    const answer = () => calls.find((c) => c.method === "answerPreCheckoutQuery")?.payload;

    it("approves a checkout only for the payer, the right plan price and Stars", async () => {
      const user = await payer();
      const payload = encodeInvoicePayload(user.id, "pro");

      await bot.handleUpdate(preCheckout(payload, PLAN_LIMITS.pro.priceStars));
      expect(answer()).toMatchObject({ ok: true });

      calls.length = 0;
      await bot.handleUpdate(preCheckout(payload, 1));
      expect(answer()).toMatchObject({ ok: false });

      calls.length = 0;
      await bot.handleUpdate(preCheckout(encodeInvoicePayload("someone-else", "pro"), PLAN_LIMITS.pro.priceStars));
      expect(answer()).toMatchObject({ ok: false });
    });

    it("activates the plan once per charge and extends it on renewal", async () => {
      const user = await payer();
      await db.user.update({ where: { id: user.id }, data: { plan: "free", planUntil: null } });
      const payload = encodeInvoicePayload(user.id, "pro");

      await bot.handleUpdate(paid(payload, "test-charge-1"));
      const first = await payer();
      expect(first.plan).toBe("pro");
      const days = (first.planUntil!.getTime() - Date.now()) / 86_400_000;
      expect(days).toBeGreaterThan(29.9);
      expect(sent()[0].text).toContain("Pro");

      // Telegram may redeliver the same update: no double extension
      await bot.handleUpdate(paid(payload, "test-charge-1"));
      expect((await payer()).planUntil!.getTime()).toBe(first.planUntil!.getTime());

      // A renewal carries Telegram's own expiry date, which wins
      const expires = Math.floor(Date.now() / 1000) + 60 * 86_400;
      await bot.handleUpdate(
        paid(payload, "test-charge-2", { subscription_expiration_date: expires, is_recurring: true }),
      );
      expect((await payer()).planUntil!.getTime()).toBe(expires * 1000);
      expect(await db.payment.count({ where: { userId: user.id } })).toBe(2);
    });

    it("answers /paysupport", async () => {
      await bot.handleUpdate(update({ text: "/paysupport", entities: [{ type: "bot_command", offset: 0, length: 11 }] }));
      expect(String(sent()[0].text)).toContain("@");
    });
  });
});

describe("moderation", () => {
  const MOD_ID = 900099;
  const TARGET_TG = 900098;
  let targetId: string;

  const callback = (from: number, data: string) =>
    ({
      update_id: Math.floor(Math.random() * 1e9),
      callback_query: {
        id: "cq1",
        from: { id: from, is_bot: false, first_name: "Mod", language_code: "en" },
        chat_instance: "ci",
        data,
        message: { message_id: 5, date: 0, chat: { id: from, type: "private" }, text: "report" },
      },
    }) as never;

  beforeAll(async () => {
    env.moderatorIds.push(String(MOD_ID));
    await db.user.deleteMany({ where: { telegramId: BigInt(TARGET_TG) } });
    targetId = (await db.user.create({ data: { telegramId: BigInt(TARGET_TG), tgFirstName: "Target", onboarded: true } })).id;
  });

  afterAll(async () => {
    env.moderatorIds.splice(env.moderatorIds.indexOf(String(MOD_ID)), 1);
    await db.user.deleteMany({ where: { telegramId: BigInt(TARGET_TG) } });
  });

  it("ignores decisions from people who aren't moderators", async () => {
    await bot.handleUpdate(callback(123, `mod:h:u:${targetId}`));
    expect((await db.user.findUniqueOrThrow({ where: { id: targetId } })).hiddenAt).toBeNull();
  });

  it("hides on a moderator's tap and tells the owner", async () => {
    await bot.handleUpdate(callback(MOD_ID, `mod:h:u:${targetId}`));
    expect((await db.user.findUniqueOrThrow({ where: { id: targetId } })).hiddenAt).not.toBeNull();
    expect(calls.find((c) => c.method === "answerCallbackQuery")?.payload.text).toBe(botMessages.en.modHidden);
    expect(sent().map((m) => m.chat_id)).toContain(TARGET_TG);
  });

  it("keep restores the profile", async () => {
    await bot.handleUpdate(callback(MOD_ID, `mod:k:u:${targetId}`));
    expect((await db.user.findUniqueOrThrow({ where: { id: targetId } })).hiddenAt).toBeNull();
  });
});

describe("interview", () => {
  const CANDIDATE = 900097;
  const OWNER = 900096;
  let applicationId: string;
  let vacancyId: string;

  const note = (fileId: string) =>
    ({
      update_id: Math.floor(Math.random() * 1e9),
      message: {
        message_id: 1,
        date: Math.floor(Date.now() / 1000),
        chat: { id: CANDIDATE, type: "private", first_name: "Cand" },
        from: { id: CANDIDATE, is_bot: false, first_name: "Cand", language_code: "en" },
        video_note: { file_id: fileId, file_unique_id: `${fileId}u`, length: 384, duration: 9 },
      },
    }) as never;

  beforeAll(async () => {
    await db.user.deleteMany({ where: { telegramId: { in: [BigInt(CANDIDATE), BigInt(OWNER)] } } });
    const owner = await db.user.create({ data: { telegramId: BigInt(OWNER), tgFirstName: "Owner", onboarded: true } });
    const candidate = await db.user.create({
      data: {
        telegramId: BigInt(CANDIDATE),
        tgFirstName: "Cand",
        language: "en",
        onboarded: true,
        consentAt: new Date(),
        consentVersion: LEGAL_VERSION,
      },
    });
    vacancyId = (
      await db.vacancy.create({
        data: { userId: owner.id, title: "React dev", description: "x", questions: ["What did you ship?", "Why us?"] },
      })
    ).id;
    applicationId = (await startInterview(vacancyId, candidate.id)).id;
  });

  afterAll(async () => {
    await db.user.deleteMany({ where: { telegramId: { in: [BigInt(CANDIDATE), BigInt(OWNER)] } } });
  });

  it("takes video notes as answers, asks the next question, then submits", async () => {
    await bot.handleUpdate(note("a1"));
    expect(sent()[0].text).toBe(botMessages.en.interviewQuestion("React dev", 2, 2, "Why us?"));
    // the profile intro is untouched while answering
    expect((await db.user.findFirstOrThrow({ where: { telegramId: BigInt(CANDIDATE) } })).videoNoteUrl).toBeNull();

    calls.length = 0;
    await bot.handleUpdate(note("a2"));
    expect(sent()[0].text).toBe(botMessages.en.interviewDone("React dev"));

    // submission (transcripts, count) runs after the reply
    await vi.waitFor(async () => {
      const app = await db.vacancyApplication.findUniqueOrThrow({ where: { id: applicationId }, include: { answers: true } });
      expect(app.status).toBe("submitted");
      expect(app.answers.map((a) => a.transcript)).toEqual(["I shipped a payments app in React", "I shipped a payments app in React"]);
    });
    expect((await db.vacancy.findUniqueOrThrow({ where: { id: vacancyId } })).applicationCount).toBe(1);
  });

  it("/cancel drops an unfinished interview", async () => {
    const candidate = await db.user.findFirstOrThrow({ where: { telegramId: BigInt(CANDIDATE) } });
    await startInterview(vacancyId, candidate.id);
    calls.length = 0;
    await bot.handleUpdate({
      update_id: 1,
      message: {
        message_id: 2,
        date: Math.floor(Date.now() / 1000),
        chat: { id: CANDIDATE, type: "private", first_name: "Cand" },
        from: { id: CANDIDATE, is_bot: false, first_name: "Cand", language_code: "en" },
        text: "/cancel",
        entities: [{ type: "bot_command", offset: 0, length: 7 }],
      },
    } as never);
    expect(sent()[0].text).toBe(botMessages.en.interviewCancelled("React dev"));
    expect(await db.vacancyApplication.count({ where: { vacancyId, userId: candidate.id } })).toBe(0);
  });
});

describe("web workspace sign-in", () => {
  const USER = 900095;
  const LOGIN_ID = "e2e-login-abcdefghijklmnopqrst";

  const fromUser = { id: USER, is_bot: false, first_name: "Hana", username: "hana_hr", language_code: "en" };

  beforeAll(async () => {
    await db.user.deleteMany({ where: { telegramId: BigInt(USER) } });
    await db.webLogin.deleteMany({ where: { id: LOGIN_ID } });
    await db.webLogin.create({ data: { id: LOGIN_ID } });
  });

  afterAll(async () => {
    await db.webLogin.deleteMany({ where: { id: LOGIN_ID } });
    await db.user.deleteMany({ where: { telegramId: BigInt(USER) } });
  });

  it("asks to confirm, signs the browser in once, and creates the account if needed", async () => {
    await bot.handleUpdate({
      update_id: 1,
      message: {
        message_id: 1,
        date: Math.floor(Date.now() / 1000),
        chat: { id: USER, type: "private", first_name: "Hana" },
        from: fromUser,
        text: `/start login_${LOGIN_ID}`,
        entities: [{ type: "bot_command", offset: 0, length: 6 }],
      },
    } as never);
    const [ask] = sent();
    expect(ask.text).toBe(botMessages.en.webLoginConfirm);
    expect(JSON.stringify(ask.reply_markup)).toContain(`wl:${LOGIN_ID}`);

    // still pending before the tap
    const pending = await app.request(`/api/auth/web/${LOGIN_ID}`);
    expect(((await pending.json()) as any).data).toEqual({ status: "pending" });

    await bot.handleUpdate({
      update_id: 2,
      callback_query: {
        id: "cq-login",
        from: fromUser,
        chat_instance: "ci",
        data: `wl:${LOGIN_ID}`,
        message: { message_id: 7, date: 0, chat: { id: USER, type: "private" }, text: "confirm" },
      },
    } as never);
    expect(calls.some((c) => c.method === "editMessageText" && c.payload.text === botMessages.en.webLoginDone)).toBe(true);

    const done = await app.request(`/api/auth/web/${LOGIN_ID}`);
    const session = ((await done.json()) as any).data;
    expect(session.status).toBe("confirmed");
    expect(session.token).toBeTruthy();
    expect(session.user).toMatchObject({ tgUsername: "hana_hr", tgFirstName: "Hana" });

    // one exchange per link
    expect((await app.request(`/api/auth/web/${LOGIN_ID}`)).status).toBe(404);
  });

  it("refuses an unknown or used link", async () => {
    calls.length = 0;
    await bot.handleUpdate({
      update_id: 3,
      message: {
        message_id: 2,
        date: Math.floor(Date.now() / 1000),
        chat: { id: USER, type: "private", first_name: "Hana" },
        from: fromUser,
        text: `/start login_${LOGIN_ID}`,
        entities: [{ type: "bot_command", offset: 0, length: 6 }],
      },
    } as never);
    expect(sent()[0].text).toBe(botMessages.en.webLoginExpired);
  });
});
