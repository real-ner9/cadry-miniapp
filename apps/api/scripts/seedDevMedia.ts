import "dotenv/config";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { uploadToS3 } from "../src/lib/s3.js";

/**
 * Uploads the bundled sample video note (prisma/samples/*) to MinIO so the
 * dev-only onboarding shortcut and e2e tests exercise the real /s3 media
 * path:  npx tsx scripts/seedDevMedia.ts
 */
async function main() {
  const dir = resolve(import.meta.dirname, "../prisma/samples");
  const video = await uploadToS3(await readFile(resolve(dir, "dev-video-note.mp4")), "samples/dev-video-note.mp4", "video/mp4");
  const thumb = await uploadToS3(await readFile(resolve(dir, "dev-video-note.jpg")), "samples/dev-video-note.jpg", "image/jpeg");
  console.log("uploaded:", video, thumb);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
