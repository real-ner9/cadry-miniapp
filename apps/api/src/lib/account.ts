import { db } from "./db.js";
import { USER_MEDIA_FOLDERS, deleteByPrefix, keyFromMediaUrl } from "./s3.js";

/**
 * Deletes an account and everything it owns: the user row (vacancies,
 * applications, shortlist, saved searches, views and usage cascade), reports
 * about the user and the user's files in S3. Payments stay without a user:
 * the charge id is needed for refunds and accounting.
 *
 * Active Stars subscriptions are cancelled by the caller first (needs the bot).
 */
export async function deleteAccount(userId: string): Promise<void> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { videoNoteUrl: true, videoNoteThumbUrl: true, thumbnailUrl: true, resumeUrl: true, vacancies: { select: { id: true } } },
  });
  if (!user) return;

  await db.$transaction([
    db.report.deleteMany({ where: { targetType: "user", targetId: userId } }),
    db.report.deleteMany({ where: { targetType: "vacancy", targetId: { in: user.vacancies.map((v) => v.id) } } }),
    db.user.delete({ where: { id: userId } }),
  ]);

  // Files go after the row: a failure here leaves orphaned files, never a half-deleted account
  const keys = [user.videoNoteUrl, user.videoNoteThumbUrl, user.thumbnailUrl, user.resumeUrl]
    .map((url) => (url ? keyFromMediaUrl(url) : null))
    // the dev sample video is shared by every dev-verified account
    .filter((key): key is string => !!key && !key.startsWith("samples/"));
  const prefixes = [...USER_MEDIA_FOLDERS.map((folder) => `${folder}/${userId}-`), ...keys];
  for (const prefix of prefixes) {
    try {
      await deleteByPrefix(prefix);
    } catch (err) {
      console.error("[account] could not delete files", prefix, err);
    }
  }
}
