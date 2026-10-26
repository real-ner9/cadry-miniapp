import { db } from "./db.js";
import { normalizeLanguage } from "./mappers.js";

/** The Telegram fields we keep, from initData's user or a bot update's `from` */
export interface TelegramProfile {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  /** Only initData carries it; bot updates don't */
  photo_url?: string;
}

/** Find the user by Telegram id and refresh their Telegram snapshot, or create them */
export async function upsertTelegramUser(tg: TelegramProfile) {
  const telegramId = BigInt(tg.id);
  const language = normalizeLanguage(tg.language_code);
  const tgFields = {
    tgUsername: tg.username ?? null,
    tgFirstName: tg.first_name,
    tgLastName: tg.last_name ?? null,
    ...(tg.photo_url !== undefined && { tgPhotoUrl: tg.photo_url }),
  };

  const existing = await db.user.findUnique({ where: { telegramId } });
  if (existing) {
    return db.user.update({
      where: { id: existing.id },
      data: { ...tgFields, ...(existing.languageManual ? {} : { language }) },
    });
  }
  return db.user.create({
    data: {
      telegramId,
      ...tgFields,
      language,
      name: [tg.first_name, tg.last_name].filter(Boolean).join(" "),
      thumbnailUrl: tg.photo_url ?? null,
    },
  });
}
