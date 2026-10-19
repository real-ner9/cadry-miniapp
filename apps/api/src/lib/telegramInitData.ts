import { createHmac, timingSafeEqual } from "crypto";

/** Subset of WebAppUser (https://core.telegram.org/bots/webapps#webappuser) */
export interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  language_code?: string;
  photo_url?: string;
  is_premium?: boolean;
  allows_write_to_pm?: boolean;
}

export interface ParsedInitData {
  user: TelegramUser | null;
  authDate: number;
  startParam: string | null;
}

/**
 * Verifies `Telegram.WebApp.initData` came from Telegram:
 *   secret = HMAC_SHA256(key = "WebAppData", data = bot_token)
 *   hash   = hex(HMAC_SHA256(key = secret, data = data_check_string))
 * where data_check_string is every field except `hash`, sorted by key,
 * joined as `key=value` with "\n".
 */
export function verifyInitData(raw: string, botToken: string, maxAgeSec = 24 * 60 * 60): boolean {
  const params = new URLSearchParams(raw);
  const hash = params.get("hash");
  if (!hash) return false;
  params.delete("hash");

  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const computed = createHmac("sha256", secret).update(dataCheckString).digest("hex");

  const a = Buffer.from(computed, "hex");
  const b = Buffer.from(hash, "hex");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;

  const authDate = Number(params.get("auth_date"));
  if (!Number.isFinite(authDate)) return false;
  return Date.now() / 1000 - authDate <= maxAgeSec;
}

export function parseInitData(raw: string): ParsedInitData | null {
  const params = new URLSearchParams(raw);
  const userJson = params.get("user");
  let user: TelegramUser | null = null;
  if (userJson) {
    try {
      const parsed = JSON.parse(userJson);
      if (typeof parsed?.id === "number" && typeof parsed?.first_name === "string") {
        user = parsed as TelegramUser;
      }
    } catch {
      return null;
    }
  }
  return {
    user,
    authDate: Number(params.get("auth_date")) || 0,
    startParam: params.get("start_param"),
  };
}
