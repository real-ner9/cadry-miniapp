import { S3Client, PutObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";

const endpoint = process.env.S3_ENDPOINT;
const bucket = process.env.S3_BUCKET;
const publicUrl = process.env.S3_PUBLIC_URL;
const accessKeyId = process.env.S3_ACCESS_KEY;
const secretAccessKey = process.env.S3_SECRET_KEY;

if (!endpoint) throw new Error("S3_ENDPOINT environment variable is required");
if (!bucket) throw new Error("S3_BUCKET environment variable is required");
if (!publicUrl) throw new Error("S3_PUBLIC_URL environment variable is required");
if (!accessKeyId) throw new Error("S3_ACCESS_KEY environment variable is required");
if (!secretAccessKey) throw new Error("S3_SECRET_KEY environment variable is required");

const s3 = new S3Client({
  endpoint,
  region: "us-east-1",
  credentials: { accessKeyId, secretAccessKey },
  forcePathStyle: true,
});

export async function uploadToS3(
  buffer: Buffer,
  key: string,
  contentType: string
): Promise<string> {
  await s3.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: buffer,
      ContentType: contentType,
    })
  );

  return `${publicUrl}/${key}`;
}

/** Download an object from S3 into a memory buffer. Used by the
 *  transcode worker to pull the raw uploaded video before handing it
 *  to ffmpeg. For short reels (<500MB) a memory buffer is fine; if we
 *  later need huge files we'd switch to a streamed download. */
export async function downloadFromS3(key: string): Promise<Buffer> {
  const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!res.Body) throw new Error(`S3 object has no body: ${key}`);
  const chunks: Buffer[] = [];
  for await (const chunk of res.Body as AsyncIterable<Uint8Array>) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/** Extract the S3 object key from a full public URL we've stored in
 *  the DB. publicUrl has the form `<S3_PUBLIC_URL>/<key>`, so the key
 *  is everything after the last slash. */
export function s3KeyFromPublicUrl(url: string): string {
  return url.substring(url.lastIndexOf("/") + 1);
}
