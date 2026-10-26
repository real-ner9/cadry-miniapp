import { Hono } from "hono";
import { getObject } from "../lib/s3.js";

export const mediaRoutes = new Hono();

// Only the prefixes the API writes; keys never change (timestamp or uuid in the
// name), so files are cached for good by browsers and Cloudflare.
const KEY = /^(video-notes|answers|images|resumes|samples)\/[A-Za-z0-9._-]+$/;

// GET /api/media/<key> — files from the private bucket, with Range support for video
mediaRoutes.get("/*", async (c) => {
  const key = c.req.path.replace(/^\/api\/media\//, "");
  if (!KEY.test(key)) return c.notFound();

  const range = c.req.header("Range");
  try {
    const object = await getObject(key, range);
    const headers: Record<string, string> = {
      "Content-Type": object.contentType,
      "Cache-Control": "public, max-age=31536000, immutable",
      "Accept-Ranges": "bytes",
    };
    if (object.length !== undefined) headers["Content-Length"] = String(object.length);
    if (object.etag) headers.ETag = object.etag;
    if (object.contentRange) headers["Content-Range"] = object.contentRange;
    return new Response(object.body, { status: range && object.contentRange ? 206 : 200, headers });
  } catch (err) {
    const status = (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 416) return c.body(null, 416);
    if (status !== 404 && (err as Error).name !== "NoSuchKey") console.error("[media] read failed:", err);
    return c.notFound();
  }
});
