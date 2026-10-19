import i18next from "i18next";
import { initReactI18next } from "react-i18next";
import type { Language } from "@cadry/types";
import en from "./en.json";
import ru from "./ru.json";

export function setupI18n(lng: Language) {
  i18next.use(initReactI18next).init({
    resources: {
      en: { translation: en },
      ru: { translation: ru },
    },
    lng,
    fallbackLng: "en",
    interpolation: { escapeValue: false },
  });
}

export function setLanguage(lng: Language) {
  if (i18next.language !== lng) void i18next.changeLanguage(lng);
}

export { i18next as i18n };
