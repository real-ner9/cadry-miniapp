import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { Bot } from "grammy";
import { createBot } from "./bot.js";
import { botMessages } from "./messages.js";
import { db, shutdown } from "../lib/db.js";

/**
 * Drives the bot with synthetic Telegram updates. Bot API calls are
 * intercepted at grammY's transformer layer (no network), the file download
 * is served from the bundled sample video, MinIO + Postgres are the real dev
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

  it("stores a video note for a known user and sends the back-to-app button", async () => {
    const user = await db.user.create({
      data: { telegramId: BigInt(TG_ID), tgFirstName: "Note", tgUsername: "note_test", language: "en" },
    });

    await bot.handleUpdate(update(videoNote));

    const updated = await db.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(updated.verifiedAt).not.toBeNull();
    expect(updated.videoNoteUrl).toMatch(/^\/s3\/.*\/video-notes\/.*\.mp4$/);
    expect(updated.videoNoteThumbUrl).toMatch(/\.jpg$/);
    expect(updated.videoNoteDuration).toBe(6);
    // first video note doubles as the avatar
    expect(updated.thumbnailUrl).toBe(updated.videoNoteThumbUrl);

    const [msg] = sent();
    expect(msg.text).toBe(botMessages.en.videoNoteSaved);
    expect(JSON.stringify(msg.reply_markup)).toContain(process.env.WEBAPP_URL!);

    // the object really landed in MinIO
    const key = updated.videoNoteUrl!.replace(/^\/s3\/[^/]+\//, "");
    const head = await realFetch(`${process.env.S3_ENDPOINT}/${process.env.S3_BUCKET}/${key}`, { method: "HEAD" });
    expect(head.status).toBe(200);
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
});
