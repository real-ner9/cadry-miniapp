import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseInitData, verifyInitData } from "./telegramInitData.js";

const BOT_TOKEN = "123456789:TEST-TOKEN-abcdefghijklmnopqrstuv";

/** Signs params exactly the way Telegram does, so verifyInitData must accept it. */
function sign(params: Record<string, string>, token = BOT_TOKEN): string {
  const dcs = Object.entries(params)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(dcs).digest("hex");
  return new URLSearchParams({ ...params, hash }).toString();
}

const user = { id: 42, first_name: "Ann", last_name: "Lee", username: "ann", language_code: "ru" };
const fresh = () => ({
  user: JSON.stringify(user),
  auth_date: String(Math.floor(Date.now() / 1000)),
  query_id: "AAHdF6IQAAAAAN0XohDhrOrc",
  signature: "not-checked-here",
});

describe("verifyInitData", () => {
  it("accepts data signed with the bot token", () => {
    expect(verifyInitData(sign(fresh()), BOT_TOKEN)).toBe(true);
  });

  it("rejects a different bot token", () => {
    expect(verifyInitData(sign(fresh()), "999:other")).toBe(false);
  });

  it("rejects tampered fields", () => {
    const raw = sign(fresh());
    const tampered = raw.replace(encodeURIComponent('"id":42'), encodeURIComponent('"id":43'));
    expect(tampered).not.toBe(raw);
    expect(verifyInitData(tampered, BOT_TOKEN)).toBe(false);
  });

  it("rejects missing hash and malformed hash", () => {
    expect(verifyInitData("user=x&auth_date=1", BOT_TOKEN)).toBe(false);
    expect(verifyInitData("user=x&auth_date=1&hash=zz", BOT_TOKEN)).toBe(false);
  });

  it("rejects expired auth_date", () => {
    const old = sign({ ...fresh(), auth_date: String(Math.floor(Date.now() / 1000) - 2 * 86_400) });
    expect(verifyInitData(old, BOT_TOKEN)).toBe(false);
    expect(verifyInitData(old, BOT_TOKEN, 3 * 86_400)).toBe(true);
  });
});

describe("parseInitData", () => {
  it("extracts the user and start_param", () => {
    const parsed = parseInitData(sign({ ...fresh(), start_param: "ref_1" }));
    expect(parsed?.user).toMatchObject({ id: 42, first_name: "Ann", username: "ann", language_code: "ru" });
    expect(parsed?.startParam).toBe("ref_1");
    expect(parsed?.authDate).toBeGreaterThan(0);
  });

  it("returns a null user when the field is absent and null on broken JSON", () => {
    expect(parseInitData("auth_date=1&hash=x")?.user).toBeNull();
    expect(parseInitData("user=%7Bnope&auth_date=1&hash=x")).toBeNull();
  });

  it("ignores a user object without the required fields", () => {
    expect(parseInitData(`user=${encodeURIComponent('{"id":"1"}')}&auth_date=1`)?.user).toBeNull();
  });
});
