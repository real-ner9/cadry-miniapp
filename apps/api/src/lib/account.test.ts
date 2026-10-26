import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db, shutdown } from "./db.js";
import { deleteAccount } from "./account.js";
import { downloadFromS3, ensureBucket, keyFromMediaUrl, uploadToS3 } from "./s3.js";

const TG_ID = 900020n;
// Not "test-charge-…": bot.test.ts cleans those up and runs in parallel
const CHARGE = "account-deletion-charge";
let userId: string;
let files: string[];

beforeAll(async () => {
  await ensureBucket();
  await db.payment.deleteMany({ where: { telegramChargeId: CHARGE } });
  await db.user.deleteMany({ where: { telegramId: TG_ID } });
  userId = (await db.user.create({ data: { telegramId: TG_ID, tgFirstName: "Leaving", onboarded: true } })).id;

  // Today's files plus an older video note that the profile no longer points at
  const old = await uploadToS3(Buffer.from("old note"), `video-notes/${userId}-1.mp4`, "video/mp4");
  const note = await uploadToS3(Buffer.from("note"), `video-notes/${userId}-2.mp4`, "video/mp4");
  const avatar = await uploadToS3(Buffer.from("avatar"), `images/${userId}-a.webp`, "image/webp");
  const resume = await uploadToS3(Buffer.from("%PDF"), `resumes/${userId}-r.pdf`, "application/pdf");
  files = [old, note, avatar, resume];
  await db.user.update({
    where: { id: userId },
    data: { videoNoteUrl: note, thumbnailUrl: avatar, resumeUrl: resume },
  });
  await db.vacancy.create({ data: { userId, title: "Gone soon", description: "x" } });
  await db.payment.create({ data: { userId, plan: "pro", stars: 750, telegramChargeId: CHARGE } });
});

afterAll(async () => {
  await db.payment.deleteMany({ where: { telegramChargeId: CHARGE } });
  await shutdown();
});

describe("deleteAccount", () => {
  it("removes the user, their vacancies and every file, and keeps the payment", async () => {
    await deleteAccount(userId);

    expect(await db.user.count({ where: { id: userId } })).toBe(0);
    expect(await db.vacancy.count({ where: { userId } })).toBe(0);
    for (const url of files) {
      await expect(downloadFromS3(keyFromMediaUrl(url)!)).rejects.toThrow();
    }
    const payment = await db.payment.findUnique({ where: { telegramChargeId: CHARGE } });
    expect(payment).toMatchObject({ userId: null, stars: 750 });
  });

  it("is a no-op for an unknown id", async () => {
    await expect(deleteAccount("missing-user")).resolves.toBeUndefined();
  });
});
