import "dotenv/config";
import { env } from "./lib/env.js"; // validates environment at startup
import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { startBot, stopBot } from "./bot/bot.js";
import { stopRateLimitCleanup } from "./lib/rateLimit.js";
import { shutdown as closeDb } from "./lib/db.js";
import { startSavedSearchJob, stopSavedSearchJob } from "./lib/savedSearchJob.js";
import { ensureBucket } from "./lib/s3.js";

const server = serve({ fetch: app.fetch, port: env.port }, (info) => {
  console.log(`API server running on http://localhost:${info.port}`);
});

ensureBucket().catch((err) => console.error("[s3] bucket check failed:", err));
startBot().catch((err) => console.error("[bot] failed to start:", err));
startSavedSearchJob();

// Release the port on exit (tsx --watch on Windows doesn't do it by itself)
const shutdown = async () => {
  stopRateLimitCleanup();
  stopSavedSearchJob();
  await stopBot().catch(() => {});
  await closeDb().catch(() => {});
  (server as any).closeAllConnections?.();
  server.close();
};
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());
