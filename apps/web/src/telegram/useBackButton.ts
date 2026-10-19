import { useEffect } from "react";
import { backButton } from "@tma.js/sdk-react";
import { isInTelegram } from "./init";

/**
 * Binds Telegram's native BackButton to a page's back handler. Returns true
 * when the native button is handling navigation (so the page can skip
 * drawing its own arrow); false in a plain browser or the dev mock.
 */
export function useTelegramBackButton(onBack?: () => void): boolean {
  const native = isInTelegram();

  useEffect(() => {
    if (!native) return;
    try {
      if (!onBack) {
        backButton.hide();
        return;
      }
      backButton.show();
      const off = backButton.onClick(onBack);
      return () => {
        off();
        try {
          backButton.hide();
        } catch {
          /* unmounted */
        }
      };
    } catch {
      return;
    }
  }, [native, onBack]);

  return native && !!onBack;
}
