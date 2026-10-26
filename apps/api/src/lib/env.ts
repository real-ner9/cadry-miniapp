/**
 * Validates environment at startup and exposes typed config.
 * Imported first from index.ts so a misconfigured process fails fast.
 */

const isProd = process.env.NODE_ENV === "production";

const required = [
  "JWT_SECRET",
  "S3_ENDPOINT",
  "S3_BUCKET",
  "S3_ACCESS_KEY",
  "S3_SECRET_KEY",
  "DATABASE_URL",
];
if (isProd) required.push("TELEGRAM_BOT_TOKEN", "TELEGRAM_BOT_USERNAME", "WEBAPP_URL");

const missing = required.filter((k) => !process.env[k]);
if (missing.length > 0) {
  throw new Error(
    `Missing required environment variables: ${missing.join(", ")}\n` +
      `Please ensure these are set in your .env file or environment.`,
  );
}

const allowUnsignedInitData = process.env.ALLOW_UNSIGNED_INIT_DATA === "true";
if (isProd && allowUnsignedInitData) {
  throw new Error("ALLOW_UNSIGNED_INIT_DATA must not be enabled in production");
}
if (!process.env.TELEGRAM_BOT_TOKEN && !allowUnsignedInitData) {
  throw new Error("TELEGRAM_BOT_TOKEN is required unless ALLOW_UNSIGNED_INIT_DATA=true (dev only)");
}

const botMode = process.env.TELEGRAM_BOT_MODE ?? (isProd ? "webhook" : "polling");
if (botMode !== "polling" && botMode !== "webhook") {
  throw new Error(`TELEGRAM_BOT_MODE must be "polling" or "webhook", got "${botMode}"`);
}
if (botMode === "webhook" && process.env.TELEGRAM_BOT_TOKEN) {
  for (const k of ["TELEGRAM_WEBHOOK_URL", "TELEGRAM_WEBHOOK_SECRET"]) {
    if (!process.env[k]) throw new Error(`${k} is required when TELEGRAM_BOT_MODE=webhook`);
  }
}

export const env = {
  isProd,
  port: Number(process.env.PORT) || 3003,
  corsOrigin: process.env.CORS_ORIGIN || "http://localhost:3002",
  jwtSecret: process.env.JWT_SECRET!,
  botToken: process.env.TELEGRAM_BOT_TOKEN || null,
  botUsername: process.env.TELEGRAM_BOT_USERNAME || null,
  /** Public HTTPS URL of the mini app, used for web_app inline buttons */
  webAppUrl: process.env.WEBAPP_URL || null,
  botMode: botMode as "polling" | "webhook",
  /** Who answers /paysupport (Telegram requires it for bots that sell digital goods) */
  supportContact: process.env.SUPPORT_CONTACT || "@real_ner9",
  /** Telegram ids that receive reports in the bot and may hide profiles and vacancies */
  moderatorIds: (process.env.MODERATOR_TELEGRAM_IDS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => /^\d+$/.test(id)),
  webhookUrl: process.env.TELEGRAM_WEBHOOK_URL || null,
  webhookSecret: process.env.TELEGRAM_WEBHOOK_SECRET || null,
  /** Dev only: accept initData without HMAC check (browser + mocked Telegram env) */
  allowUnsignedInitData,
};

console.log(
  `✓ Environment OK (bot: ${env.botToken ? env.botMode : "disabled"}, unsigned initData: ${allowUnsignedInitData ? "allowed" : "rejected"})`,
);
