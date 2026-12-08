/**
 * The dev shortcuts (a mocked Telegram user in a plain browser, "skip the
 * video note", "activate a plan without paying", "sign in without the bot")
 * exist for the automated tests only. Playwright switches them on with this
 * localStorage flag (playwright.config.ts); a person running the dev servers
 * gets the same flow as production. A production build never has them.
 */
export const TEST_MODE_KEY = "cadry:e2e";

function read(): boolean {
  if (!import.meta.env.DEV) return false;
  try {
    return localStorage.getItem(TEST_MODE_KEY) === "1";
  } catch {
    return false;
  }
}

export const testMode = read();
