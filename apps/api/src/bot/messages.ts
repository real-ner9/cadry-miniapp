import type { Language } from "@cadry/types";

interface BotStrings {
  welcome: string;
  openApp: string;
  backToApp: string;
  requestVideoNote: string;
  notVideoNote: string;
  videoNoteSaved: string;
  needApp: string;
  processingFailed: string;
  fallback: string;
}

export const botMessages: Record<Language, BotStrings> = {
  en: {
    welcome:
      "Hi! Cadry is a hiring app that lives inside Telegram: a short video intro, your resume and AI-powered candidate search.\n\nTap the button below to open it.",
    openApp: "Open Cadry",
    backToApp: "Back to Cadry",
    requestVideoNote:
      "Record a video note (up to 60 seconds) right here in this chat 🎥\n\nTell who you are, what you do and what you're looking for. It becomes the intro on your profile and confirms you're a real person.\n\nTip: hold the microphone button and tap it once to switch to the camera.",
    notVideoNote:
      "That's a regular video. Please send a video note — the round one. Hold the microphone button in the message bar and tap it once to switch to the camera.",
    videoNoteSaved: "Got it ✅ Your intro is saved. Go back to Cadry to finish your profile.",
    needApp: "Open Cadry first so I know who you are, then send your video note.",
    processingFailed: "Couldn't save the video note, please try sending it again.",
    fallback: "Send a video note to update your intro, or open Cadry.",
  },
  ru: {
    welcome:
      "Привет! Cadry — приложение для найма внутри Telegram: короткий кружок о себе, резюме и AI-поиск кандидатов.\n\nНажми кнопку ниже, чтобы открыть.",
    openApp: "Открыть Cadry",
    backToApp: "Вернуться в Cadry",
    requestVideoNote:
      "Запиши кружок (до 60 секунд) прямо здесь, в этом чате 🎥\n\nРасскажи, кто ты, чем занимаешься и что ищешь. Кружок станет визиткой в твоём профиле и подтвердит, что ты реальный человек.\n\nПодсказка: зажми кнопку микрофона и коснись её один раз, чтобы переключиться на камеру.",
    notVideoNote:
      "Это обычное видео. Нужен именно кружок — круглое видеосообщение. Зажми кнопку микрофона в строке ввода и коснись её один раз, чтобы переключиться на камеру.",
    videoNoteSaved: "Готово ✅ Кружок сохранён. Вернись в Cadry, чтобы заполнить профиль.",
    needApp: "Сначала открой Cadry, чтобы я понял, кто ты, а потом отправь кружок.",
    processingFailed: "Не удалось сохранить кружок, попробуй отправить ещё раз.",
    fallback: "Отправь кружок, чтобы обновить визитку, или открой Cadry.",
  },
};
