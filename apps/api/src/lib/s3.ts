import {
  CreateBucketCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

/**
 * Private S3 bucket for media (video notes, avatars, resumes): SeaweedFS in
 * docker-compose, any S3 works. Nothing is exposed directly — the API serves
 * the files through GET /api/media/<key>, so stored links are relative and work
 * through the dev tunnel and in production alike.
 */
const endpoint = process.env.S3_ENDPOINT;
const bucket = process.env.S3_BUCKET;
const accessKeyId = process.env.S3_ACCESS_KEY;
const secretAccessKey = process.env.S3_SECRET_KEY;

if (!endpoint) throw new Error("S3_ENDPOINT environment variable is required");
if (!bucket) throw new Error("S3_BUCKET environment variable is required");
if (!accessKeyId) throw new Error("S3_ACCESS_KEY environment variable is required");
if (!secretAccessKey) throw new Error("S3_SECRET_KEY environment variable is required");

const s3 = new S3Client({
  endpoint,
  region: "us-east-1",
  credentials: { accessKeyId, secretAccessKey },
  forcePathStyle: true,
});

export const MEDIA_PREFIX = "/api/media";

export const mediaUrl = (key: string) => `${MEDIA_PREFIX}/${key}`;

/** Object key from a stored media URL, or null for anything that isn't ours */
export function keyFromMediaUrl(url: string): string | null {
  return url.startsWith(`${MEDIA_PREFIX}/`) ? url.slice(MEDIA_PREFIX.length + 1) : null;
}

/** Creates the bucket on first start */
export async function ensureBucket() {
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucket }));
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  }
}

/** Stores an object and returns its media URL */
export async function uploadToS3(buffer: Buffer, key: string, contentType: string): Promise<string> {
  await s3.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: buffer, ContentType: contentType }));
  return mediaUrl(key);
}

/** Streams an object, optionally a byte range (video players seek with Range requests) */
export async function getObject(key: string, range?: string) {
  const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: range }));
  if (!res.Body) throw new Error(`S3 object has no body: ${key}`);
  return {
    body: res.Body.transformToWebStream(),
    contentType: res.ContentType ?? "application/octet-stream",
    length: res.ContentLength,
    contentRange: res.ContentRange,
    etag: res.ETag,
  };
}

/** Downloads a whole object into memory (resumes, a few MB at most) */
export async function downloadFromS3(key: string): Promise<Buffer> {
  const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!res.Body) throw new Error(`S3 object has no body: ${key}`);
  return Buffer.from(await res.Body.transformToByteArray());
}

/** Deletes every object whose key starts with prefix; returns how many were removed */
export async function deleteByPrefix(prefix: string): Promise<number> {
  let removed = 0;
  let token: string | undefined;
  do {
    const page = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
    const keys = (page.Contents ?? []).map((o) => ({ Key: o.Key! }));
    if (keys.length > 0) {
      await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys, Quiet: true } }));
      removed += keys.length;
    }
    token = page.NextContinuationToken;
  } while (token);
  return removed;
}

/** Folders that hold a user's files; every key there starts with `<folder>/<userId>-` */
export const USER_MEDIA_FOLDERS = ["video-notes", "answers", "images", "resumes"] as const;
