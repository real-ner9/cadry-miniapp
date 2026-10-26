import "dotenv/config";
import { db, shutdown } from "../src/lib/db.js";
import { MEDIA_PREFIX, downloadFromS3, keyFromMediaUrl } from "../src/lib/s3.js";
import { extractPdfText } from "../src/lib/pdfText.js";

/**
 * Re-extracts resumeText for every user with a stored PDF — run after
 * changing the text cleaner in lib/pdfText.ts:  npx tsx scripts/reparseResumes.ts
 */
async function main() {
  const users = await db.user.findMany({
    where: { resumeUrl: { startsWith: MEDIA_PREFIX } },
    select: { id: true, name: true, resumeUrl: true },
  });
  console.log(`Re-parsing ${users.length} resume(s)...`);
  for (const u of users) {
    const key = keyFromMediaUrl(u.resumeUrl!)!;
    try {
      const text = await extractPdfText(await downloadFromS3(key));
      await db.user.update({ where: { id: u.id }, data: { resumeText: text || null } });
      console.log(`  ${u.name ?? u.id}: ${text.length} chars`);
    } catch (err) {
      console.error(`  ${u.name ?? u.id}: failed`, err);
    }
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(shutdown);
