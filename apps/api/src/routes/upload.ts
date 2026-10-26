import { Hono } from "hono";
import { extname } from "path";
import sharp from "sharp";
import type { ApiResponse, User } from "@cadry/types";
import { db } from "../lib/db.js";
import { uploadToS3 } from "../lib/s3.js";
import { authMiddleware } from "../middleware/auth.js";
import { rateLimit } from "../lib/rateLimit.js";
import { extractPdfText } from "../lib/pdfText.js";
import { toUser } from "../lib/mappers.js";

type AuthEnv = { Variables: { userId: string } };

export const uploadRoutes = new Hono<AuthEnv>();
uploadRoutes.use("*", authMiddleware, rateLimit({ windowMs: 60_000, maxRequests: 20 }));

const MAX_IMAGE_SIZE = 10 * 1024 * 1024;
const MAX_PDF_SIZE = 5 * 1024 * 1024;
const AVATAR_SIZE = 512;

const IMAGE_TYPES = new Map<string, string[]>([
  ["image/jpeg", [".jpg", ".jpeg"]],
  ["image/png", [".png"]],
  ["image/webp", [".webp"]],
  ["image/heic", [".heic"]],
  ["image/heif", [".heif"]],
]);

async function readFile(c: any): Promise<File | null> {
  const body = await c.req.parseBody();
  const file = body.file;
  return file instanceof File ? file : null;
}

// POST /api/upload — images (avatar)
uploadRoutes.post("/", async (c) => {
  try {
    const file = await readFile(c);
    if (!file) return c.json<ApiResponse>({ success: false, error: "No file provided" }, 400);

    const ext = extname(file.name).toLowerCase();
    const allowedExt = IMAGE_TYPES.get(file.type);
    if (!allowedExt || !allowedExt.includes(ext)) {
      return c.json<ApiResponse>({ success: false, error: "Only jpg, png, webp or heic images are allowed" }, 400);
    }
    if (file.size > MAX_IMAGE_SIZE) {
      return c.json<ApiResponse>({ success: false, error: "Image must be under 10MB" }, 400);
    }

    // Re-encode to a 512px square webp; the output also drops EXIF (GPS, camera)
    let image: Buffer;
    try {
      image = await sharp(Buffer.from(await file.arrayBuffer()))
        .rotate()
        .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: "cover", withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer();
    } catch {
      return c.json<ApiResponse>({ success: false, error: "Could not read this image, try a jpg or png" }, 400);
    }

    const filename = `images/${c.get("userId")}-${crypto.randomUUID()}.webp`;
    const url = await uploadToS3(image, filename, "image/webp");
    return c.json<ApiResponse<{ url: string; filename: string }>>({ success: true, data: { url, filename } });
  } catch (err) {
    console.error("[upload] image failed:", err);
    return c.json<ApiResponse>({ success: false, error: "Failed to upload file" }, 500);
  }
});

// POST /api/upload/resume — PDF resume; stores the file and its extracted text
uploadRoutes.post("/resume", async (c) => {
  const userId = c.get("userId");
  try {
    const file = await readFile(c);
    if (!file) return c.json<ApiResponse>({ success: false, error: "No file provided" }, 400);
    if (file.type !== "application/pdf" || extname(file.name).toLowerCase() !== ".pdf") {
      return c.json<ApiResponse>({ success: false, error: "Resume must be a PDF" }, 400);
    }
    if (file.size > MAX_PDF_SIZE) {
      return c.json<ApiResponse>({ success: false, error: "Resume must be under 5MB" }, 400);
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    // Unguessable name: /api/media has no auth, the link itself is the access.
    // The user id prefix lets account deletion find every file.
    const resumeUrl = await uploadToS3(buffer, `resumes/${userId}-${crypto.randomUUID()}.pdf`, "application/pdf");

    let resumeText = "";
    try {
      resumeText = await extractPdfText(buffer);
    } catch (err) {
      console.error("[upload] pdf text extraction failed:", err);
    }

    const updated = await db.user.update({
      where: { id: userId },
      data: { resumeUrl, resumeText: resumeText || null },
    });

    return c.json<ApiResponse<User>>({ success: true, data: toUser(updated, { includePrivate: true }) });
  } catch (err) {
    console.error("[upload] resume failed:", err);
    return c.json<ApiResponse>({ success: false, error: "Failed to upload resume" }, 500);
  }
});
