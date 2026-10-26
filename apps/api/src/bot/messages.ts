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
  invoiceTitle: Record<"pro" | "max", string>;
  invoiceDescription: Record<"pro" | "max", string>;
  planActivated: (plan: string, until: string) => string;
  planRenewed: (plan: string, until: string) => string;
  paySupport: (contact: string) => string;
  newApplicant: (name: string, vacancy: string) => string;
  newApplicantScored: (name: string, vacancy: string, score: number, reason: string) => string;
  savedSearchMatches: (query: string, lines: string[]) => string;
  openApplicants: string;
  openSearch: string;
  needConsent: string;
  legal: (privacyUrl: string, termsUrl: string) => string;
  accountDeleted: string;
  profileHidden: (contact: string) => string;
  vacancyHidden: (title: string, contact: string) => string;
  modReport: (what: string, reason: string, comment: string | null, total: number, autoHidden: boolean) => string;
  modTargetUser: (name: string) => string;
  modTargetVacancy: (title: string) => string;
  modReasons: Record<"video" | "fake" | "spam" | "offensive" | "other", string>;
  modOpen: string;
  modHide: string;
  modKeep: string;
  modHidden: string;
  modKept: string;
  commands: { start: string; privacy: string; paysupport: string; cancel: string };
  interviewQuestion: (vacancy: string, n: number, total: number, question: string) => string;
  interviewDone: (vacancy: string) => string;
  interviewCancelled: (vacancy: string) => string;
  nothingToCancel: string;
  webLoginConfirm: string;
  webLoginButton: string;
  webLoginDone: string;
  webLoginExpired: string;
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
    invoiceTitle: { pro: "Cadry Pro — 30 days", max: "Cadry Max — 30 days" },
    invoiceDescription: {
      pro: "Sharper AI matching, applicant scoring, saved searches with alerts, who viewed your profile. Renews monthly, cancel any time in Telegram settings.",
      max: "Everything in Pro plus deep candidate analysis, side-by-side comparison, AI vacancy writer and the strongest model. Renews monthly, cancel any time in Telegram settings.",
    },
    planActivated: (plan, until) => `Cadry ${plan} is on ✨ Active until ${until}.`,
    planRenewed: (plan, until) => `Cadry ${plan} renewed, active until ${until}. Thanks for staying!`,
    paySupport: (contact) =>
      `Payment questions: write to ${contact} with your payment date. Refunds are possible within 7 days if you didn't use the paid features. Subscriptions can be cancelled any time in Telegram → Settings → My Stars.`,
    newApplicant: (name, vacancy) => `New applicant for «${vacancy}»: ${name}.`,
    newApplicantScored: (name, vacancy, score, reason) =>
      `New applicant for «${vacancy}»: ${name} — ${score}% match.\n\n${reason}`,
    savedSearchMatches: (query, lines) => `New candidates for your search «${query}»:\n\n${lines.join("\n")}`,
    openApplicants: "Open applicants",
    openSearch: "Open search",
    needConsent: "Open Cadry and accept the terms first, then send your video note.",
    legal: (privacyUrl, termsUrl) => `Privacy policy: ${privacyUrl}\nTerms of use: ${termsUrl}`,
    accountDeleted:
      "Your Cadry account is deleted: profile, video note, resume, vacancies and shortlist are gone. Thanks for trying Cadry. Open the app any time to start over.",
    profileHidden: (contact) =>
      `Your profile was hidden from search after complaints from other users: it seems to break the Cadry rules. If you think this is a mistake, write to ${contact}.`,
    vacancyHidden: (title, contact) =>
      `Your vacancy «${title}» was hidden after complaints from other users. If you think this is a mistake, write to ${contact}.`,
    modReport: (what, reason, comment, total, autoHidden) =>
      `⚠️ Report: ${what}\nReason: ${reason}${comment ? `\nComment: ${comment}` : ""}\nOpen reports: ${total}` +
      (autoHidden ? "\n\nHidden automatically until you decide." : ""),
    modTargetUser: (name) => `profile ${name}`,
    modTargetVacancy: (title) => `vacancy «${title}»`,
    modReasons: {
      video: "inappropriate video",
      fake: "fake or someone else's identity",
      spam: "spam or ads",
      offensive: "offensive content",
      other: "other",
    },
    modOpen: "Open",
    modHide: "Hide",
    modKeep: "Keep",
    modHidden: "Hidden ✅ The owner was notified.",
    modKept: "Kept ✅ Reports closed.",
    commands: { start: "Open Cadry", privacy: "Privacy policy and terms", paysupport: "Payment support", cancel: "Stop answering a vacancy" },
    interviewQuestion: (vacancy, n, total, question) =>
      (n === 1 ? `Applying for «${vacancy}». Answer ${total === 1 ? "one question" : `${total} questions`} with video notes, up to a minute each.\n\n` : "") +
      `Question ${n} of ${total}:\n${question}\n\nRecord a video note to answer. /cancel to stop.`,
    interviewDone: (vacancy) => `Done ✅ Your application for «${vacancy}» is sent with your answers. The employer will see it in Cadry.`,
    interviewCancelled: (vacancy) => `Application for «${vacancy}» cancelled. You can apply again any time.`,
    nothingToCancel: "There is nothing to cancel: you're not answering any vacancy right now.",
    webLoginConfirm:
      "Sign in to the Cadry workspace in your browser?\n\nConfirm only if you are signing in on the site yourself right now. Never confirm a link someone sent you.",
    webLoginButton: "Yes, sign me in",
    webLoginDone: "Signed in ✅ Go back to the browser.",
    webLoginExpired: "This sign-in link has expired. Open the site and try again.",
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
    invoiceTitle: { pro: "Cadry Pro — 30 дней", max: "Cadry Max — 30 дней" },
    invoiceDescription: {
      pro: "Точнее AI-подбор, авторазбор откликов, сохранённые поиски с уведомлениями, кто смотрел профиль. Продлевается раз в месяц, отменить можно в настройках Telegram.",
      max: "Всё из Pro, плюс глубокий разбор кандидата, сравнение, AI-вакансия и самая сильная модель. Продлевается раз в месяц, отменить можно в настройках Telegram.",
    },
    planActivated: (plan, until) => `Cadry ${plan} подключён ✨ Действует до ${until}.`,
    planRenewed: (plan, until) => `Cadry ${plan} продлён до ${until}. Спасибо, что остаёшься!`,
    paySupport: (contact) =>
      `Вопросы по оплате: напиши ${contact} и укажи дату платежа. Вернём звёзды в течение 7 дней, если платными функциями не пользовались. Подписку можно отменить в любой момент: Telegram → Настройки → Мои звёзды.`,
    newApplicant: (name, vacancy) => `Новый отклик на «${vacancy}»: ${name}.`,
    newApplicantScored: (name, vacancy, score, reason) =>
      `Новый отклик на «${vacancy}»: ${name} — совпадение ${score}%.\n\n${reason}`,
    savedSearchMatches: (query, lines) => `Новые кандидаты по поиску «${query}»:\n\n${lines.join("\n")}`,
    openApplicants: "Открыть отклики",
    openSearch: "Открыть поиск",
    needConsent: "Сначала открой Cadry и прими условия, а потом отправь кружок.",
    legal: (privacyUrl, termsUrl) => `Политика конфиденциальности: ${privacyUrl}\nПользовательское соглашение: ${termsUrl}`,
    accountDeleted:
      "Аккаунт Cadry удалён: профиль, кружок, резюме, вакансии и избранное стёрты. Спасибо, что попробовал Cadry. Открой приложение в любой момент, чтобы начать заново.",
    profileHidden: (contact) =>
      `Твой профиль скрыт из поиска после жалоб других пользователей: похоже, он нарушает правила Cadry. Если это ошибка, напиши ${contact}.`,
    vacancyHidden: (title, contact) =>
      `Вакансия «${title}» скрыта после жалоб других пользователей. Если это ошибка, напиши ${contact}.`,
    modReport: (what, reason, comment, total, autoHidden) =>
      `⚠️ Жалоба: ${what}\nПричина: ${reason}${comment ? `\nКомментарий: ${comment}` : ""}\nОткрытых жалоб: ${total}` +
      (autoHidden ? "\n\nСкрыто автоматически до твоего решения." : ""),
    modTargetUser: (name) => `профиль ${name}`,
    modTargetVacancy: (title) => `вакансия «${title}»`,
    modReasons: {
      video: "неприемлемое видео",
      fake: "фейк или чужая личность",
      spam: "спам или реклама",
      offensive: "оскорбительный контент",
      other: "другое",
    },
    modOpen: "Открыть",
    modHide: "Скрыть",
    modKeep: "Оставить",
    modHidden: "Скрыто ✅ Владельцу отправлено уведомление.",
    modKept: "Оставлено ✅ Жалобы закрыты.",
    commands: { start: "Открыть Cadry", privacy: "Политика и условия", paysupport: "Помощь с оплатой", cancel: "Отменить ответы на вакансию" },
    interviewQuestion: (vacancy, n, total, question) =>
      (n === 1 ? `Отклик на «${vacancy}». Ответь на ${total === 1 ? "вопрос" : `${total} вопроса`} кружками, до минуты каждый.\n\n` : "") +
      `Вопрос ${n} из ${total}:\n${question}\n\nЗапиши кружок, чтобы ответить. /cancel — отменить.`,
    interviewDone: (vacancy) => `Готово ✅ Отклик на «${vacancy}» отправлен вместе с ответами. Работодатель увидит его в Cadry.`,
    interviewCancelled: (vacancy) => `Отклик на «${vacancy}» отменён. Откликнуться заново можно в любой момент.`,
    nothingToCancel: "Отменять нечего: сейчас ты не отвечаешь ни на одну вакансию.",
    webLoginConfirm:
      "Войти в кабинет Cadry в браузере?\n\nПодтверждай, только если ты сам сейчас входишь на сайте. Никогда не подтверждай ссылку, которую тебе прислали.",
    webLoginButton: "Да, войти",
    webLoginDone: "Вход выполнен ✅ Вернись в браузер.",
    webLoginExpired: "Ссылка для входа устарела. Открой сайт и попробуй ещё раз.",
  },
};
