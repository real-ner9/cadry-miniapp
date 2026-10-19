import {
  backButton,
  emitEvent,
  init,
  isTMA,
  miniApp,
  mockTelegramEnv,
  openTelegramLink as sdkOpenTelegramLink,
  retrieveRawInitData,
  viewport,
} from "@tma.js/sdk-react";
import type { Language } from "@cadry/types";

const BG = "#0D0D0D";

let inTelegram = false;
let mocked = false;

// Matches the seeded main dev account (telegramId 1 → Savva). The API
// accepts this unsigned initData only with ALLOW_UNSIGNED_INIT_DATA=true.
const DEV_USER = { id: 1, first_name: "Savva", username: "savva", language_code: "ru" };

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
}

/**
 * Boot the Telegram SDK. Outside Telegram in dev the environment is mocked so
 * the app runs in a normal browser; in production it simply reports "not in
 * Telegram" and the auth screen explains what to do.
 */
export function initTelegram(): void {
  if (!isTMA()) {
    if (!import.meta.env.DEV) return;
    mockDevEnv();
  }

  try {
    init();
    inTelegram = true;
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

  try {
    backButton.mount();
  } catch (err) {
    console.warn("[telegram] backButton unavailable:", err);
  }
}

/** True when running inside a real Telegram client (not the dev mock). */
export function isInTelegram(): boolean {
  return inTelegram && !mocked;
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

/** Open a t.me link natively inside Telegram, or in a new tab elsewhere. */
export function openTelegramLink(url: string): void {
  if (isInTelegram()) {
    try {
      sdkOpenTelegramLink(url);
      return;
    } catch {
      /* fall back to a plain link */
    }
  }
  window.open(url, "_blank", "noopener");
}
