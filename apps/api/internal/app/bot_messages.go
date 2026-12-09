package app

import (
	"fmt"
	"strings"
	"time"
)

// botStrings is everything the bot says, per language.
type botStrings struct {
	welcome, openApp, backToApp, requestVideoNote, notVideoNote, videoNoteSaved, needApp, processingFailed, fallback string
	// loader steps (the spinner emoji is added in front) and the receipt for one interview answer
	loaderWatching, loaderSaving string
	answerSaved                  func(n, total int) string
	invoiceTitle, invoiceDescription                                                                                 map[string]string
	planActivated, planRenewed                                                                                       func(plan, until string) string
	paySupport                                                                                                       func(contact string) string
	newApplicant                                                                                                     func(name, vacancy string) string
	newApplicantScored                                                                                               func(name, vacancy string, score int, reason string) string
	savedSearchMatches                                                                                               func(query string, lines []string) string
	openApplicants, openSearch, needConsent                                                                          string
	openVacancy, vacancyGone                                                                                         string
	noteAsk, noteReplace, noteKeep, noteKept, noteGone, noteReplacing                                                string
	// Contact requests (h_contacts.go)
	contactRequest                                                     func(name, title, vacancy, message string) string
	contactReply                                                       func(name, vacancy, message string) string
	contactAccepted                                                    func(name, vacancy string) string
	contactOpened, contactWrite                                        func(name string) string
	contactAccept, contactDecline, contactDeclined, contactGone, openProfile string
	// Small talk: canned lines for things people send the bot for no reason, one picked at random
	noteCompliments, voiceReplies, photoReplies, stickerReplies, fileReplies []string
	vacancyLink                                                                                                      func(title, location string) string
	legal                                                                                                            func(privacyURL, termsURL string) string
	accountDeleted                                                                                                   string
	profileHidden                                                                                                    func(contact string) string
	vacancyHidden                                                                                                    func(title, contact string) string
	modReport                                                                                                        func(what, reason string, comment *string, total int, autoHidden bool) string
	modTargetUser, modTargetVacancy                                                                                  func(string) string
	modReasons                                                                                                       map[string]string
	modOpen, modHide, modKeep, modHidden, modKept                                                                    string
	cmdStart, cmdPrivacy, cmdPaysupport, cmdCancel                                                                   string
	interviewQuestion                                                                                                func(vacancy string, n, total int, question string) string
	interviewDone, interviewCancelled                                                                                func(vacancy string) string
	nothingToCancel, webLoginConfirm, webLoginButton, webLoginDone, webLoginExpired                                  string // The bot's public face: /about, and the texts on its profile and empty chat
	about                                                                                                            func(workspaceURL string) string
	aboutButton, cmdAbout, description, shortDescription                                                             string
}

func (m *botStrings) label(key string) string {
	switch key {
	case "openApp":
		return m.openApp
	case "backToApp":
		return m.backToApp
	case "openApplicants":
		return m.openApplicants
	case "openSearch":
		return m.openSearch
	case "openVacancy":
		return m.openVacancy
	case "openProfile":
		return m.openProfile
	}
	return m.openApp
}

func messagesFor(language string) *botStrings {
	if language == "ru" {
		return botRU
	}
	return botEN
}

var botEN = &botStrings{
	welcome:          "Hi! This is Cadry: hiring right inside Telegram.\n\nCandidates record a video note about themselves and answer a vacancy's questions with video notes. AI transcribes the answers and suggests who to start with.\n\nTap the button below to open the app.",
	openApp:          "Open Cadry",
	backToApp:        "Back to Cadry",
	requestVideoNote: "Record a video note (up to 60 seconds) right here in this chat 🎥\n\nTell who you are, what you do and what you're looking for. It becomes the intro on your profile and confirms you're a real person.\n\nTip: hold the microphone button and tap it once to switch to the camera.",
	notVideoNote:     "That's a regular video. Please send a video note — the round one. Hold the microphone button in the message bar and tap it once to switch to the camera.",
	videoNoteSaved:   "Got it ✅ Your intro is saved. Go back to Cadry to finish your profile.",
	needApp:          "Open Cadry first so I know who you are, then send your video note.",
	processingFailed: "Couldn't save the video note, please try sending it again.",
	loaderWatching:   "Got your video note…",
	loaderSaving:     "Saving it…",
	answerSaved:      func(n, total int) string { return fmt.Sprintf("✅ Answer %d of %d saved", n, total) },
	fallback:         "Send a video note to update your intro, or open Cadry.",
	invoiceTitle:     map[string]string{"pro": "Cadry Pro — 30 days", "max": "Cadry Max — 30 days"},
	invoiceDescription: map[string]string{
		"pro": "Sharper AI matching, applicant scoring, saved searches with alerts, who viewed your profile. Renews monthly, cancel any time in Telegram settings.",
		"max": "Everything in Pro plus deep candidate analysis, side-by-side comparison, AI vacancy writer and the strongest model. Renews monthly, cancel any time in Telegram settings.",
	},
	planActivated: func(plan, until string) string {
		return fmt.Sprintf("Cadry %s is on ✨ Active until %s.", plan, until)
	},
	planRenewed: func(plan, until string) string {
		return fmt.Sprintf("Cadry %s renewed, active until %s. Thanks for staying!", plan, until)
	},
	paySupport: func(contact string) string {
		return fmt.Sprintf("Payment questions: write to %s with your payment date. Refunds are possible within 7 days if you didn't use the paid features. Subscriptions can be cancelled any time in Telegram → Settings → My Stars.", contact)
	},
	newApplicant: func(name, vacancy string) string { return fmt.Sprintf("New applicant for «%s»: %s.", vacancy, name) },
	newApplicantScored: func(name, vacancy string, score int, reason string) string {
		return fmt.Sprintf("New applicant for «%s»: %s — %d%% match.\n\n%s", vacancy, name, score, reason)
	},
	savedSearchMatches: func(query string, lines []string) string {
		return fmt.Sprintf("New candidates for your search «%s»:\n\n%s", query, strings.Join(lines, "\n"))
	},
	openApplicants: "Open applicants",
	openSearch:     "Open search",
	openVacancy:    "Open the vacancy",
	noteAsk:        "Your profile already has a video note. Replace it with this one?",
	noteReplace:    "Replace",
	noteKeep:       "Keep the old one",
	noteKept:       "OK, your profile keeps the video note it had.",
	noteGone:       "I can't find that video note any more. Send it again.",
	noteReplacing:  "Replacing the video note in your profile.",
	contactRequest: func(name, title, vacancy, message string) string {
		who := name
		if title != "" {
			who += ", " + title
		}
		text := who + " would like to get in touch"
		if vacancy != "" {
			text += " about the vacancy «" + vacancy + "»"
		}
		text += "."
		if message != "" {
			text += "\n\n«" + message + "»"
		}
		return text + "\n\nIf you reply, you both see each other's usernames and can write directly. Until then your username stays hidden."
	},
	contactReply: func(name, vacancy, message string) string {
		text := "There is an answer to your application for «" + vacancy + "»: " + name + " would like to talk."
		if message != "" {
			text += "\n\n«" + message + "»"
		}
		return text
	},
	contactAccepted: func(name, vacancy string) string {
		if vacancy != "" {
			return "Request accepted: " + name + " is ready to talk about «" + vacancy + "»."
		}
		return "Request accepted: " + name + " is ready to talk."
	},
	contactOpened:   func(name string) string { return "Contacts are open. " + name + " can write to you now too." },
	contactWrite:    func(name string) string { return "Write to " + name },
	contactAccept:   "Reply",
	contactDecline:  "Not interested",
	contactDeclined: "OK, declined. The sender isn't told.",
	contactGone:     "This request is no longer available.",
	openProfile:     "Open the profile",
	noteCompliments: []string{
		"Looking great! But what was that for?",
		"Nice shot, the camera likes you. Why did you send it, though?",
		"Ten out of ten. Still, I wasn't expecting a video note.",
	},
	voiceReplies: []string{
		"Great voice, have a like. I can't listen to voice messages yet, though: I take video notes.",
		"Liked it without listening, honestly. I don't do voice messages yet, send a video note instead.",
		"A voice like that belongs on the radio. In here I only understand video notes.",
	},
	photoReplies: []string{
		"Nice picture. If it's for your avatar, change it in the app: Profile → Edit.",
		"Fire. I don't keep photos, though: the avatar is set in the app.",
	},
	stickerReplies: []string{
		"Sticker noted.",
		"Same to you. Shall we get back to work?",
		"I'd answer with a sticker, but they only gave me text.",
	},
	fileReplies: []string{
		"Got the file, but there's nothing I can do with it here. A resume is uploaded in the app: Profile → Edit.",
		"Thanks, but files go into the app. Here I only take video notes.",
	},
	vacancyGone:    "This vacancy is no longer available.",
	vacancyLink: func(title, location string) string {
		if location != "" {
			return fmt.Sprintf("Vacancy «%s», %s. Open it to read the details and apply.", title, location)
		}
		return fmt.Sprintf("Vacancy «%s». Open it to read the details and apply.", title)
	},
	needConsent:    "Open Cadry and accept the terms first, then send your video note.",
	legal: func(privacyURL, termsURL string) string {
		return fmt.Sprintf("Privacy policy: %s\nTerms of use: %s", privacyURL, termsURL)
	},
	accountDeleted: "Your Cadry account is deleted: profile, video note, resume, vacancies and shortlist are gone. Thanks for trying Cadry. Open the app any time to start over.",
	profileHidden: func(contact string) string {
		return fmt.Sprintf("Your profile was hidden from search after complaints from other users: it seems to break the Cadry rules. If you think this is a mistake, write to %s.", contact)
	},
	vacancyHidden: func(title, contact string) string {
		return fmt.Sprintf("Your vacancy «%s» was hidden after complaints from other users. If you think this is a mistake, write to %s.", title, contact)
	},
	modReport: func(what, reason string, comment *string, total int, autoHidden bool) string {
		s := fmt.Sprintf("⚠️ Report: %s\nReason: %s", what, reason)
		if comment != nil && *comment != "" {
			s += "\nComment: " + *comment
		}
		s += fmt.Sprintf("\nOpen reports: %d", total)
		if autoHidden {
			s += "\n\nHidden automatically until you decide."
		}
		return s
	},
	modTargetUser:    func(name string) string { return "profile " + name },
	modTargetVacancy: func(title string) string { return "vacancy «" + title + "»" },
	modReasons: map[string]string{
		"video": "inappropriate video", "fake": "fake or someone else's identity", "spam": "spam or ads",
		"offensive": "offensive content", "other": "other",
	},
	modOpen:          "Open",
	modHide:          "Hide",
	modKeep:          "Keep",
	modHidden:        "Hidden ✅ The owner was notified.",
	modKept:          "Kept ✅ Reports closed.",
	cmdAbout:         "How Cadry works",
	aboutButton:      "How it works",
	description:      "Cadry is hiring inside Telegram.\n\nCandidates record a video note about themselves and answer a vacancy's questions with video notes. AI transcribes the answers and helps the employer decide who to start with.\n\nTap Start to open the app.",
	shortDescription: "Hiring in Telegram: a video intro, video-note answers to vacancy questions and AI matching.",
	about: func(workspaceURL string) string {
		text := "How Cadry works\n\n" +
			"1. An employer creates a vacancy and adds up to three questions.\n" +
			"2. A candidate applies and the bot asks the questions one by one. Each answer is a video note of up to a minute.\n" +
			"3. The answers are transcribed. The employer reads them and watches the video notes of those who fit.\n\n" +
			"AI scores words only: looks and voice are never analysed. You talk to each other directly in Telegram.\n\n" +
			"Looking for a job: record a video note about yourself and apply to vacancies.\n" +
			"Hiring: create a vacancy in the app"
		if workspaceURL != "" {
			text += " or in the workspace on a computer: " + workspaceURL
		}
		return text + "."
	},
	cmdStart:      "Open Cadry",
	cmdPrivacy:    "Privacy policy and terms",
	cmdPaysupport: "Payment support",
	cmdCancel:     "Stop answering a vacancy",
	interviewQuestion: func(vacancy string, n, total int, question string) string {
		s := ""
		if n == 1 {
			count := "one question"
			if total != 1 {
				count = fmt.Sprintf("%d questions", total)
			}
			s = fmt.Sprintf("Applying for «%s». Answer %s with video notes, up to a minute each.\n\n", vacancy, count)
		}
		return s + fmt.Sprintf("Question %d of %d:\n%s\n\nRecord a video note to answer. /cancel to stop.", n, total, question)
	},
	interviewDone: func(vacancy string) string {
		return fmt.Sprintf("Done ✅ Your application for «%s» is sent with your answers. The employer will see it in Cadry.", vacancy)
	},
	interviewCancelled: func(vacancy string) string {
		return fmt.Sprintf("Application for «%s» cancelled. You can apply again any time.", vacancy)
	},
	nothingToCancel: "There is nothing to cancel: you're not answering any vacancy right now.",
	webLoginConfirm: "Sign in to the Cadry workspace in your browser?\n\nConfirm only if you are signing in on the site yourself right now. Never confirm a link someone sent you.",
	webLoginButton:  "Yes, sign me in",
	webLoginDone:    "Signed in ✅ Go back to the browser.",
	webLoginExpired: "This sign-in link has expired. Open the site and try again.",
}

var botRU = &botStrings{
	welcome:          "Привет! Это Cadry — найм прямо в Telegram.\n\nКандидаты записывают кружок о себе и отвечают кружками на вопросы вакансии. AI расшифровывает ответы и подсказывает, с кого начать.\n\nНажми кнопку ниже, чтобы открыть приложение.",
	openApp:          "Открыть Cadry",
	backToApp:        "Вернуться в Cadry",
	requestVideoNote: "Запиши кружок (до 60 секунд) прямо здесь, в этом чате 🎥\n\nРасскажи, кто ты, чем занимаешься и что ищешь. Кружок станет визиткой в твоём профиле и подтвердит, что ты реальный человек.\n\nПодсказка: зажми кнопку микрофона и коснись её один раз, чтобы переключиться на камеру.",
	notVideoNote:     "Это обычное видео. Нужен именно кружок — круглое видеосообщение. Зажми кнопку микрофона в строке ввода и коснись её один раз, чтобы переключиться на камеру.",
	videoNoteSaved:   "Готово ✅ Кружок сохранён. Вернись в Cadry, чтобы заполнить профиль.",
	needApp:          "Сначала открой Cadry, чтобы я понял, кто ты, а потом отправь кружок.",
	processingFailed: "Не удалось сохранить кружок, попробуй отправить ещё раз.",
	loaderWatching:   "Поймал кружок…",
	loaderSaving:     "Сохраняю…",
	answerSaved:      func(n, total int) string { return fmt.Sprintf("✅ Ответ %d из %d записан", n, total) },
	fallback:         "Отправь кружок, чтобы обновить визитку, или открой Cadry.",
	invoiceTitle:     map[string]string{"pro": "Cadry Pro — 30 дней", "max": "Cadry Max — 30 дней"},
	invoiceDescription: map[string]string{
		"pro": "Точнее AI-подбор, авторазбор откликов, сохранённые поиски с уведомлениями, кто смотрел профиль. Продлевается раз в месяц, отменить можно в настройках Telegram.",
		"max": "Всё из Pro, плюс глубокий разбор кандидата, сравнение, AI-вакансия и самая сильная модель. Продлевается раз в месяц, отменить можно в настройках Telegram.",
	},
	planActivated: func(plan, until string) string {
		return fmt.Sprintf("Cadry %s подключён ✨ Действует до %s.", plan, until)
	},
	planRenewed: func(plan, until string) string {
		return fmt.Sprintf("Cadry %s продлён до %s. Спасибо, что остаёшься!", plan, until)
	},
	paySupport: func(contact string) string {
		return fmt.Sprintf("Вопросы по оплате: напиши %s и укажи дату платежа. Вернём звёзды в течение 7 дней, если платными функциями не пользовались. Подписку можно отменить в любой момент: Telegram → Настройки → Мои звёзды.", contact)
	},
	newApplicant: func(name, vacancy string) string {
		return fmt.Sprintf("Новый отклик на «%s»: %s.", vacancy, name)
	},
	newApplicantScored: func(name, vacancy string, score int, reason string) string {
		return fmt.Sprintf("Новый отклик на «%s»: %s — совпадение %d%%.\n\n%s", vacancy, name, score, reason)
	},
	savedSearchMatches: func(query string, lines []string) string {
		return fmt.Sprintf("Новые кандидаты по поиску «%s»:\n\n%s", query, strings.Join(lines, "\n"))
	},
	openApplicants: "Открыть отклики",
	openSearch:     "Открыть поиск",
	openVacancy:    "Открыть вакансию",
	noteAsk:        "В профиле уже есть кружок. Заменить его этим?",
	noteReplace:    "Заменить",
	noteKeep:       "Оставить старый",
	noteKept:       "Ок, в профиле остался прежний кружок.",
	noteGone:       "Этот кружок уже не найти. Отправь его ещё раз.",
	noteReplacing:  "Меняю кружок в профиле.",
	contactRequest: func(name, title, vacancy, message string) string {
		who := name
		if title != "" {
			who += ", " + title
		}
		text := who + " хочет связаться с тобой"
		if vacancy != "" {
			text += " по вакансии «" + vacancy + "»"
		}
		text += "."
		if message != "" {
			text += "\n\n«" + message + "»"
		}
		return text + "\n\nЕсли ответишь, вы увидите ники друг друга и сможете писать напрямую. До этого твой ник скрыт."
	},
	contactReply: func(name, vacancy, message string) string {
		text := "По твоему отклику на «" + vacancy + "» есть ответ: " + name + " хочет пообщаться."
		if message != "" {
			text += "\n\n«" + message + "»"
		}
		return text
	},
	contactAccepted: func(name, vacancy string) string {
		if vacancy != "" {
			return "Запрос принят: " + name + " на связи по вакансии «" + vacancy + "»."
		}
		return "Запрос принят: " + name + " на связи."
	},
	contactOpened:   func(name string) string { return "Контакт открыт. Теперь " + name + " тоже может тебе написать." },
	contactWrite:    func(name string) string { return "Написать: " + name },
	contactAccept:   "Ответить",
	contactDecline:  "Не интересно",
	contactDeclined: "Ок, отклонил. Отправителю об этом не сообщаю.",
	contactGone:     "Этот запрос уже недоступен.",
	openProfile:     "Открыть профиль",
	noteCompliments: []string{
		"Классно выглядишь! Но зачем это мне?",
		"Отличный кадр, камера тебя любит. А зачем прислал-то?",
		"Десять из десяти. Но кружок я сейчас не ждал.",
	},
	voiceReplies: []string{
		"Голос огонь, держи лайк. Но голосовые я пока не слушаю: понимаю только кружки.",
		"Лайкнул не слушая, честно. Голосовые пока не умею, лучше запиши кружок.",
		"С таким голосом на радио. А тут я понимаю только кружки.",
	},
	photoReplies: []string{
		"Красивое. Если это на аватарку, она меняется в приложении: Профиль → Редактировать.",
		"Огонь. Но фото я не храню: аватарку ставят в приложении.",
	},
	stickerReplies: []string{
		"Стикер принят к сведению.",
		"И тебе того же. Вернёмся к работе?",
		"Ответил бы стикером, но мне выдали только текст.",
	},
	fileReplies: []string{
		"Файл получил, но тут мне с ним делать нечего. Резюме загружается в приложении: Профиль → Редактировать.",
		"Спасибо, но файлы — это в приложение. Здесь я принимаю только кружки.",
	},
	vacancyGone:    "Эта вакансия больше недоступна.",
	vacancyLink: func(title, location string) string {
		if location != "" {
			return fmt.Sprintf("Вакансия «%s», %s. Открой, чтобы прочитать подробности и откликнуться.", title, location)
		}
		return fmt.Sprintf("Вакансия «%s». Открой, чтобы прочитать подробности и откликнуться.", title)
	},
	needConsent:    "Сначала открой Cadry и прими условия, а потом отправь кружок.",
	legal: func(privacyURL, termsURL string) string {
		return fmt.Sprintf("Политика конфиденциальности: %s\nПользовательское соглашение: %s", privacyURL, termsURL)
	},
	accountDeleted: "Аккаунт Cadry удалён: профиль, кружок, резюме, вакансии и избранное стёрты. Спасибо, что попробовал Cadry. Открой приложение в любой момент, чтобы начать заново.",
	profileHidden: func(contact string) string {
		return fmt.Sprintf("Твой профиль скрыт из поиска после жалоб других пользователей: похоже, он нарушает правила Cadry. Если это ошибка, напиши %s.", contact)
	},
	vacancyHidden: func(title, contact string) string {
		return fmt.Sprintf("Вакансия «%s» скрыта после жалоб других пользователей. Если это ошибка, напиши %s.", title, contact)
	},
	modReport: func(what, reason string, comment *string, total int, autoHidden bool) string {
		s := fmt.Sprintf("⚠️ Жалоба: %s\nПричина: %s", what, reason)
		if comment != nil && *comment != "" {
			s += "\nКомментарий: " + *comment
		}
		s += fmt.Sprintf("\nОткрытых жалоб: %d", total)
		if autoHidden {
			s += "\n\nСкрыто автоматически до твоего решения."
		}
		return s
	},
	modTargetUser:    func(name string) string { return "профиль " + name },
	modTargetVacancy: func(title string) string { return "вакансия «" + title + "»" },
	modReasons: map[string]string{
		"video": "неприемлемое видео", "fake": "фейк или чужая личность", "spam": "спам или реклама",
		"offensive": "оскорбительный контент", "other": "другое",
	},
	modOpen:          "Открыть",
	modHide:          "Скрыть",
	modKeep:          "Оставить",
	modHidden:        "Скрыто ✅ Владельцу отправлено уведомление.",
	modKept:          "Оставлено ✅ Жалобы закрыты.",
	cmdAbout:         "Как работает Cadry",
	aboutButton:      "Как это работает",
	description:      "Cadry — найм в Telegram.\n\nКандидаты записывают кружок о себе и отвечают кружками на вопросы вакансии. AI расшифровывает ответы и помогает работодателю выбрать, с кого начать.\n\nНажмите «Начать», чтобы открыть приложение.",
	shortDescription: "Найм в Telegram: кружок о себе, ответы на вопросы вакансии кружками и AI-подбор.",
	about: func(workspaceURL string) string {
		text := "Как работает Cadry\n\n" +
			"1. Работодатель создаёт вакансию и добавляет до трёх вопросов.\n" +
			"2. Кандидат откликается, бот задаёт вопросы по одному. На каждый — кружок до минуты.\n" +
			"3. Ответы расшифровываются в текст. Работодатель читает их и смотрит кружки тех, кто подошёл.\n\n" +
			"AI оценивает только слова: внешность и голос не анализируются. Общаетесь вы напрямую в Telegram.\n\n" +
			"Ищете работу: запишите кружок о себе и откликайтесь на вакансии.\n" +
			"Нанимаете: создайте вакансию в приложении"
		if workspaceURL != "" {
			text += " или в кабинете на компьютере: " + workspaceURL
		}
		return text + "."
	},
	cmdStart:      "Открыть Cadry",
	cmdPrivacy:    "Политика и условия",
	cmdPaysupport: "Помощь с оплатой",
	cmdCancel:     "Отменить ответы на вакансию",
	interviewQuestion: func(vacancy string, n, total int, question string) string {
		s := ""
		if n == 1 {
			count := "вопрос"
			if total != 1 {
				count = fmt.Sprintf("%d вопроса", total)
			}
			s = fmt.Sprintf("Отклик на «%s». Ответь на %s кружками, до минуты каждый.\n\n", vacancy, count)
		}
		return s + fmt.Sprintf("Вопрос %d из %d:\n%s\n\nЗапиши кружок, чтобы ответить. /cancel — отменить.", n, total, question)
	},
	interviewDone: func(vacancy string) string {
		return fmt.Sprintf("Готово ✅ Отклик на «%s» отправлен вместе с ответами. Работодатель увидит его в Cadry.", vacancy)
	},
	interviewCancelled: func(vacancy string) string {
		return fmt.Sprintf("Отклик на «%s» отменён. Откликнуться заново можно в любой момент.", vacancy)
	},
	nothingToCancel: "Отменять нечего: сейчас ты не отвечаешь ни на одну вакансию.",
	webLoginConfirm: "Войти в кабинет Cadry в браузере?\n\nПодтверждай, только если ты сам сейчас входишь на сайте. Никогда не подтверждай ссылку, которую тебе прислали.",
	webLoginButton:  "Да, войти",
	webLoginDone:    "Вход выполнен ✅ Вернись в браузер.",
	webLoginExpired: "Ссылка для входа устарела. Открой сайт и попробуй ещё раз.",
}

var monthsRU = []string{"января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"}

// formatDate is "30 December 2026" or "30 декабря 2026 г.", like toLocaleDateString
// with day, long month and year (dates are shown in UTC).
func formatDate(t time.Time, language string) string {
	t = t.UTC()
	if language == "ru" {
		return fmt.Sprintf("%d %s %d г.", t.Day(), monthsRU[t.Month()-1], t.Year())
	}
	return fmt.Sprintf("%d %s %d", t.Day(), t.Month().String(), t.Year())
}
