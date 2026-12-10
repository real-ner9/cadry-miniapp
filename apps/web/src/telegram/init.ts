import {
  backButton,
  emitEvent,
  init,
  invoice,
  isTMA,
  miniApp,
  mockTelegramEnv,
  openTelegramLink as sdkOpenTelegramLink,
  postEvent,
  retrieveRawInitData,
  swipeBehavior,
  openLink,
  viewport,
} from "@tma.js/sdk-react";
import type { Language } from "@cadry/types";
import { testMode } from "@/lib/testMode";

const BG = "#0D0D0D";

let mocked = false;

// The SDK keeps launch params in sessionStorage, so after a reload isTMA() is
// true even in a plain browser. Remember that this tab runs the dev mock.
const MOCK_KEY = "cadry:dev-mock";

// The dev account from apps/api/.env (DEV_TELEGRAM_*), the same one the seed
// keeps and the tests sign in as. The API accepts this unsigned initData only
// with ALLOW_UNSIGNED_INIT_DATA=true.
const DEV_USER = __DEV_TELEGRAM_USER__ ?? {
  id: 1,
  first_name: "Dev",
  username: "dev_user",
  language_code: "ru",
};

function mockDevEnv() {
  const noInsets = { left: 0, top: 0, bottom: 0, right: 0 } as const;
  const themeParams = {
    bg_color: BG,
    secondary_bg_color: "#181818",
    section_bg_color: "#181818",
    header_bg_color: BG,
    text_color: "#ffffff",
    hint_color: "#8b8b8b",
    subtitle_text_color: "#8b8b8b",
    section_header_text_color: "#ffd181",
    link_color: "#ff8437",
    accent_text_color: "#ff8437",
    button_color: "#ff8437",
    button_text_color: "#ffffff",
    destructive_text_color: "#f87171",
  } as const;

  mockTelegramEnv({
    launchParams: {
      tgWebAppThemeParams: themeParams,
      tgWebAppData: new URLSearchParams([
        ["user", JSON.stringify(DEV_USER)],
        ["hash", "dev"],
        ["signature", "dev"],
        ["auth_date", String(Math.floor(Date.now() / 1000))],
      ]),
      tgWebAppVersion: "8",
      tgWebAppPlatform: "tdesktop",
    },
    onEvent(event) {
      if (event.name === "web_app_request_theme") {
        return emitEvent("theme_changed", { theme_params: themeParams });
      }
      if (event.name === "web_app_request_viewport") {
        return emitEvent("viewport_changed", {
          height: window.innerHeight,
          width: window.innerWidth,
          is_expanded: true,
          is_state_stable: true,
        });
      }
      if (event.name === "web_app_request_content_safe_area") {
        return emitEvent("content_safe_area_changed", noInsets);
      }
      if (event.name === "web_app_request_safe_area") {
        return emitEvent("safe_area_changed", noInsets);
      }
    },
  });
  mocked = true;
  try {
    sessionStorage.setItem(MOCK_KEY, "1");
  } catch {
    /* storage blocked: the next reload just mocks again */
  }
}

function wasMocked(): boolean {
  try {
    return sessionStorage.getItem(MOCK_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Boot the Telegram SDK. Outside Telegram it simply reports "not in Telegram"
 * and the page shows the landing or the workspace sign-in, in dev as in
 * production. Only the automated tests get a mocked Telegram user (testMode).
 */
export function initTelegram(): void {
  if (!isTMA() || (testMode && wasMocked())) {
    if (!testMode) return;
    mockDevEnv();
  }

  try {
    init();
  } catch (err) {
    console.warn("[telegram] init failed:", err);
    return;
  }

  try {
    miniApp.mount();
    miniApp.setHeaderColor(BG);
    miniApp.setBgColor(BG);
    miniApp.ready();
  } catch (err) {
    console.warn("[telegram] miniApp setup skipped:", err);
  }

  try {
    void viewport.mount().then(() => {
      try {
        viewport.expand();
      } catch {
        /* older clients */
      }
    });
  } catch (err) {
    console.warn("[telegram] viewport setup skipped:", err);
  }

  // Scrolling a page must never drag the whole app down and collapse it; it
  // still closes by its header. Telegram before 7.7 has no such switch.
  try {
    swipeBehavior.mount();
    swipeBehavior.disableVertical();
  } catch {
    /* older clients */
  }

  try {
    backButton.mount();
  } catch (err) {
    console.warn("[telegram] backButton unavailable:", err);
  }
}

/** True when running inside a real Telegram client (not the dev mock). */
export function isInTelegram(): boolean {
  try {
    return isTMA() && !mocked;
  } catch {
    return false;
  }
}

export function getInitDataRaw(): string | null {
  try {
    return retrieveRawInitData() ?? null;
  } catch {
    return null;
  }
}

/** Language from Telegram's `language_code`; falls back to the browser. */
export function getTelegramLanguage(): Language {
  let code: string | undefined;
  try {
    const raw = retrieveRawInitData();
    const userJson = raw ? new URLSearchParams(raw).get("user") : null;
    code = userJson ? (JSON.parse(userJson) as { language_code?: string }).language_code : undefined;
  } catch {
    /* fall through */
  }
  code ??= navigator.language;
  return code?.toLowerCase().startsWith("ru") ? "ru" : "en";
}

/**
 * Open a t.me link natively inside Telegram (closes the mini app and shows
 * the chat), or in a new tab elsewhere. Tries the SDK wrapper first, then
 * the raw bridge event, then Telegram's own URL-scheme fallback — the SDK
 * wrapper returns an Either instead of throwing, so a silent Left used to
 * leave the user on the same screen.
 */
export function openTelegramLink(url: string): void {
  if (!isInTelegram()) {
    window.open(url, "_blank", "noopener");
    return;
  }

  const parsed = new URL(url);
  const pathFull = parsed.pathname + parsed.search;

  try {
    const result = sdkOpenTelegramLink(url) as unknown;
    const failed = typeof result === "object" && result !== null && (result as { _tag?: string })._tag === "Left";
    if (!failed) return;
    console.warn("[telegram] openTelegramLink returned Left:", result);
  } catch (err) {
    console.warn("[telegram] openTelegramLink threw:", err);
  }

  try {
    postEvent("web_app_open_tg_link", { path_full: pathFull });
    return;
  } catch (err) {
    console.warn("[telegram] web_app_open_tg_link failed:", err);
  }

  window.location.href = `https://telegram.me${pathFull}`;
}

/**
 * Hand the user over to the bot chat to record a video note. Opening a
 * t.me link to the *same* chat the mini app was launched from doesn't
 * reliably bring that chat forward on mobile (the mini app stays on top),
 * so after a best-effort link open we close the mini app: the bot chat —
 * with the instructions already delivered — is what sits underneath.
 */
/** Opens a page in the phone's browser, outside Telegram (the mini app stays open). */
export function openInBrowser(url: string): void {
  if (isInTelegram()) {
    try {
      if (openLink.isAvailable()) {
        openLink(url);
        return;
      }
    } catch {
      // fall through to a plain new tab
    }
  }
  window.open(url, "_blank", "noopener");
}

export function goToBotChat(botUrl: string): void {
  if (!isInTelegram()) {
    window.open(botUrl, "_blank", "noopener");
    return;
  }
  openTelegramLink(botUrl);
  setTimeout(closeMiniApp, 300);
}

/** Close the mini app; a no-op in the browser. */
export function closeMiniApp(): void {
  if (!isInTelegram()) return;
  try {
    miniApp.close();
  } catch {
    try {
      postEvent("web_app_close");
    } catch {
      /* nothing more we can do */
    }
  }
}

export type InvoiceResult = "paid" | "cancelled" | "failed" | "pending";

/** Open a Telegram Stars invoice link inside the mini app and wait for the outcome. */
export async function openInvoice(url: string): Promise<InvoiceResult> {
  try {
    return (await invoice.openUrl(url)) as InvoiceResult;
  } catch (err) {
    console.warn("[telegram] invoice failed:", err);
    return "failed";
  }
}
