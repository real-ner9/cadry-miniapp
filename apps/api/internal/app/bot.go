package app

import (
	"math/rand/v2"
	"context"
	"crypto/subtle"
	"fmt"
	"log/slog"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	api "github.com/real-ner9/cadry-miniapp/apps/api"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/tg"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// Bot is the Telegram bot running inside the API process.
type Bot struct {
	app *App
	api *tg.Client
	me  *tg.User
	// pictures maps "<name>-<language>" to the file id Telegram gave the first upload
	pictures sync.Map
	// awaitingNote: telegram id → when the app asked that person to record a
	// video note (onboarding, "record again"); the next note is then saved as asked
	awaitingNote sync.Map
	// heldNotes: telegram id → a note sent out of the blue by someone who
	// already has one, kept until they say whether it replaces the old one
	heldNotes sync.Map
}

// heldNote is a video note waiting for "replace / keep".
type heldNote struct {
	note      *tg.VideoNote
	chatID    int64
	messageID int64
	at        time.Time
}

// noteWindow is how long a request to record, or a question about a note, stays open.
const noteWindow = time.Hour

const (
	noteReplaceData = "vn:y"
	noteKeepData    = "vn:n"
)

// expectsNote: the app asked this person for a video note within the last hour. Asked once, used once.
func (b *Bot) expectsNote(telegramID int64) bool {
	at, ok := b.awaitingNote.LoadAndDelete(telegramID)
	return ok && time.Since(at.(time.Time)) < noteWindow
}

// newBot wires a bot to an API client (tests pass one pointed at a fake server).
func newBot(a *App, api *tg.Client) *Bot { return &Bot{app: a, api: api} }

type appButton struct {
	label string // openApp | backToApp | openApplicants | openSearch
	path  string
}

// openAppKeyboard is an inline web_app button, optionally deep-linked to a path.
// Telegram only accepts https URLs.
func (a *App) openAppKeyboard(language string, b appButton) *tg.InlineKeyboardMarkup {
	if !strings.HasPrefix(a.cfg.WebAppURL, "https://") {
		return nil
	}
	url := strings.TrimRight(a.cfg.WebAppURL, "/") + b.path
	return &tg.InlineKeyboardMarkup{InlineKeyboard: [][]tg.InlineKeyboardButton{{
		{Text: messagesFor(language).label(b.label), WebApp: &tg.WebAppInfo{URL: url}},
	}}}
}

// legalURL is the public URL of a legal page; the pages work without signing in.
func (a *App) legalURL(page string) string {
	if a.cfg.WebAppURL == "" {
		return ""
	}
	return strings.TrimRight(a.cfg.WebAppURL, "/") + "/legal/" + page
}

// ── start-up ────────────────────────────────────────────────────────────────

// start loads the bot's identity, sets its commands and menu button, then
// long-polls (dev) or registers the webhook (production).
func (b *Bot) start(ctx context.Context) error {
	me, err := b.api.GetMe(ctx)
	if err != nil {
		return fmt.Errorf("getMe: %w", err)
	}
	b.me = me
	for _, language := range []string{"en", "ru"} {
		m := messagesFor(language)
		code := language
		if language == "en" {
			code = ""
		}
		err := b.api.SetMyCommands(ctx, []tg.BotCommand{
			{Command: "start", Description: m.cmdStart},
			{Command: "about", Description: m.cmdAbout},
			{Command: "privacy", Description: m.cmdPrivacy},
			{Command: "paysupport", Description: m.cmdPaysupport},
			{Command: "cancel", Description: m.cmdCancel},
		}, code)
		if err != nil {
			slog.Error("bot: could not set the commands", "err", err)
		}
		// The profile line and the empty-chat text; the picture above that text
		// can only be uploaded through BotFather (brand/botfather-description-*.png)
		if err := b.api.SetMyDescription(ctx, m.description, code); err != nil {
			slog.Error("bot: could not set the description", "err", err)
		}
		if err := b.api.SetMyShortDescription(ctx, m.shortDescription, code); err != nil {
			slog.Error("bot: could not set the short description", "err", err)
		}
	}
	// The chat's menu button opens the mini app at this environment's WEBAPP_URL,
	// so every bot points at its own deployment without a BotFather step.
	if b.app.cfg.WebAppURL != "" {
		if err := b.api.SetWebAppMenuButton(ctx, "Cadry", b.app.cfg.WebAppURL); err != nil {
			slog.Error("bot: could not set the menu button", "err", err)
		}
	}

	if b.app.cfg.BotMode == "polling" {
		if err := b.api.DeleteWebhook(ctx); err != nil {
			return fmt.Errorf("deleteWebhook: %w", err)
		}
		slog.Info("bot polling", "username", me.Username)
		go b.poll(ctx)
		return nil
	}
	if err := b.api.SetWebhook(ctx, b.app.cfg.WebhookURL, b.app.cfg.WebhookSecret); err != nil {
		return fmt.Errorf("setWebhook: %w", err)
	}
	slog.Info("bot webhook", "username", me.Username, "url", b.app.cfg.WebhookURL)
	return nil
}

// poll handles updates one at a time until ctx ends.
func (b *Bot) poll(ctx context.Context) {
	var offset int64
	for ctx.Err() == nil {
		updates, err := b.api.GetUpdates(ctx, offset, 30)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			slog.Error("bot: getUpdates failed", "err", err)
			select {
			case <-ctx.Done():
				return
			case <-time.After(3 * time.Second):
			}
			continue
		}
		for _, u := range updates {
			offset = u.UpdateID + 1
			b.handle(ctx, u)
		}
	}
}

// webhook takes updates from Telegram in webhook mode.
func (b *Bot) webhook(w http.ResponseWriter, r *http.Request) {
	secret := r.Header.Get("X-Telegram-Bot-Api-Secret-Token")
	if subtle.ConstantTimeCompare([]byte(secret), []byte(b.app.cfg.WebhookSecret)) != 1 {
		http.Error(w, "secret token is wrong", http.StatusUnauthorized)
		return
	}
	var u tg.Update
	if !readJSON(r, &u) {
		w.WriteHeader(http.StatusOK)
		return
	}
	// Telegram retries slow webhooks; answer within 10s and let the handler finish
	done := make(chan struct{})
	go func() {
		defer close(done)
		b.handle(context.WithoutCancel(r.Context()), u)
	}()
	select {
	case <-done:
	case <-time.After(10 * time.Second):
		slog.Warn("bot: webhook handler is slow, answered early", "update", u.UpdateID)
	}
	w.WriteHeader(http.StatusOK)
}

// ── routing ─────────────────────────────────────────────────────────────────

var (
	webLoginStart = regexp.MustCompile(`^login_([A-Za-z0-9_-]{20,40})$`)
	vacancyStart  = regexp.MustCompile(`^v_([a-z0-9]{10,40})$`)
	webLoginData  = regexp.MustCompile(`^wl:([A-Za-z0-9_-]{20,40})$`)
	contactData   = regexp.MustCompile(`^cr:([ad]):([a-z0-9]{10,40})$`)
	modData       = regexp.MustCompile(`^mod:([hk]):([uv]):(.+)$`)
)

// command returns the bot command a message starts with ("" when none) and the text after it.
func (b *Bot) command(m *tg.Message) (string, string) {
	if m.Text == "" || len(m.Entities) == 0 || m.Entities[0].Type != "bot_command" || m.Entities[0].Offset != 0 {
		return "", ""
	}
	end := m.Entities[0].Length
	if end > len(m.Text) {
		end = len(m.Text)
	}
	cmd := m.Text[1:end]
	if at := strings.IndexByte(cmd, '@'); at >= 0 {
		// a command addressed to another bot isn't ours
		if b.me == nil || !strings.EqualFold(cmd[at+1:], b.me.Username) {
			return "", ""
		}
		cmd = cmd[:at]
	}
	return strings.ToLower(cmd), strings.TrimSpace(m.Text[end:])
}

func (b *Bot) handle(ctx context.Context, u tg.Update) {
	defer func() {
		if p := recover(); p != nil {
			slog.Error("bot: handler panic", "panic", p, "update", u.UpdateID)
		}
	}()
	var err error
	switch {
	case u.Message != nil:
		err = b.onMessage(ctx, u.Message)
	case u.CallbackQuery != nil:
		err = b.onCallback(ctx, u.CallbackQuery)
	case u.PreCheckoutQuery != nil:
		err = b.onPreCheckout(ctx, u.PreCheckoutQuery)
	}
	if err != nil {
		if tg.IsAPIError(err) {
			slog.Error("bot: request error", "err", err)
		} else {
			slog.Error("bot: handler error", "err", err)
		}
	}
}

func fromLanguage(u *tg.User) string {
	if u == nil {
		return "en"
	}
	return normalizeLanguage(u.LanguageCode)
}

func (b *Bot) reply(ctx context.Context, m *tg.Message, text string, markup *tg.InlineKeyboardMarkup) error {
	return b.api.SendMessage(ctx, m.Chat.ID, text, tg.SendOptions{ReplyMarkup: markup})
}

func (b *Bot) onMessage(ctx context.Context, m *tg.Message) error {
	switch cmd, arg := b.command(m); cmd {
	case "start":
		return b.onStart(ctx, m, arg)
	case "about", "help":
		return b.sendAbout(ctx, m.Chat.ID, fromLanguage(m.From))
	case "paysupport", "support":
		return b.reply(ctx, m, messagesFor(fromLanguage(m.From)).paySupport(b.app.cfg.SupportContact), nil)
	case "privacy", "terms":
		privacy, terms := b.app.legalURL("privacy"), b.app.legalURL("terms")
		if privacy == "" {
			return nil
		}
		return b.api.SendMessage(ctx, m.Chat.ID, messagesFor(fromLanguage(m.From)).legal(privacy, terms), tg.SendOptions{DisableLinkPreview: true})
	case "cancel":
		return b.onCancel(ctx, m)
	}
	switch {
	case m.SuccessfulPayment != nil:
		return b.onPayment(ctx, m)
	case m.VideoNote != nil && m.From != nil:
		return b.onVideoNote(ctx, m)
	case m.Video != nil:
		return b.reply(ctx, m, messagesFor(fromLanguage(m.From)).notVideoNote, nil)
	case m.Voice != nil || m.Audio != nil:
		return b.smallTalk(ctx, m, "👍", messagesFor(fromLanguage(m.From)).voiceReplies)
	case len(m.Photo) > 0:
		return b.smallTalk(ctx, m, "🔥", messagesFor(fromLanguage(m.From)).photoReplies)
	case m.Sticker != nil || m.Animation != nil:
		return b.smallTalk(ctx, m, "😁", messagesFor(fromLanguage(m.From)).stickerReplies)
	case m.Document != nil:
		return b.smallTalk(ctx, m, "👌", messagesFor(fromLanguage(m.From)).fileReplies)
	}
	language := fromLanguage(m.From)
	return b.reply(ctx, m, messagesFor(language).fallback, b.app.openAppKeyboard(language, appButton{label: "openApp"}))
}

// smallTalk answers something sent for no reason: a reaction on the message
// and one of a few canned lines. No AI behind it, on purpose.
func (b *Bot) smallTalk(ctx context.Context, m *tg.Message, emoji string, lines []string) error {
	b.react(ctx, m, emoji)
	language := fromLanguage(m.From)
	return b.reply(ctx, m, pick(lines), b.app.openAppKeyboard(language, appButton{label: "openApp"}))
}

// react puts an emoji on a message; decoration, so a failure is only logged.
func (b *Bot) react(ctx context.Context, m *tg.Message, emoji string) {
	if err := b.api.SetMessageReaction(ctx, m.Chat.ID, m.MessageID, emoji); err != nil {
		slog.Debug("bot: reaction", "err", err)
	}
}

func pick(lines []string) string {
	if len(lines) == 0 {
		return ""
	}
	return lines[rand.IntN(len(lines))]
}

func (b *Bot) onCallback(ctx context.Context, q *tg.CallbackQuery) error {
	if match := webLoginData.FindStringSubmatch(q.Data); match != nil {
		return b.onWebLoginConfirm(ctx, q, match[1])
	}
	if match := modData.FindStringSubmatch(q.Data); match != nil {
		return b.onModeration(ctx, q, match[1] == "h", match[2], match[3])
	}
	if match := contactData.FindStringSubmatch(q.Data); match != nil {
		return b.onContactDecision(ctx, q, match[1] == "a", match[2])
	}
	if q.Data == noteReplaceData || q.Data == noteKeepData {
		return b.onNoteDecision(ctx, q, q.Data == noteReplaceData)
	}
	if q.Data == aboutData {
		if err := b.api.AnswerCallbackQuery(ctx, q.ID, ""); err != nil {
			slog.Debug("bot: answer callback", "err", err)
		}
		return b.sendAbout(ctx, q.From.ID, normalizeLanguage(q.From.LanguageCode))
	}
	return nil
}

// ── handlers ────────────────────────────────────────────────────────────────

func (b *Bot) onStart(ctx context.Context, m *tg.Message, arg string) error {
	language := fromLanguage(m.From)
	msgs := messagesFor(language)
	// t.me/<bot>?start=login_<id> from the web workspace: ask before signing the browser in
	if match := webLoginStart.FindStringSubmatch(arg); match != nil {
		open, err := b.app.openWebLogin(ctx, match[1])
		if err != nil {
			return err
		}
		if !open {
			return b.reply(ctx, m, msgs.webLoginExpired, nil)
		}
		return b.reply(ctx, m, msgs.webLoginConfirm, &tg.InlineKeyboardMarkup{InlineKeyboard: [][]tg.InlineKeyboardButton{{
			{Text: msgs.webLoginButton, CallbackData: "wl:" + match[1]},
		}}})
	}
	// t.me/<bot>?start=v_<id>: a vacancy someone sent in a chat
	if match := vacancyStart.FindStringSubmatch(arg); match != nil {
		var title, location string
		err := b.app.db.QueryRow(ctx, `SELECT v."title", coalesce(v."location", '') FROM "Vacancy" v JOIN "User" u ON u."id" = v."userId"
			WHERE v."id" = $1 AND `+visibleVacancySQL, match[1]).Scan(&title, &location)
		if isNoRows(err) {
			return b.reply(ctx, m, msgs.vacancyGone, b.app.openAppKeyboard(language, appButton{label: "openApp"}))
		}
		if err != nil {
			return err
		}
		return b.reply(ctx, m, msgs.vacancyLink(title, location), b.app.openAppKeyboard(language, appButton{label: "openVacancy", path: "/vacancy/" + match[1]}))
	}
	// The greeting: the banner, what Cadry is, the app button and "How it works"
	keyboard := b.app.openAppKeyboard(language, appButton{label: "openApp"})
	if keyboard == nil {
		keyboard = &tg.InlineKeyboardMarkup{}
	}
	keyboard.InlineKeyboard = append(keyboard.InlineKeyboard, []tg.InlineKeyboardButton{{Text: msgs.aboutButton, CallbackData: aboutData}})
	return b.sendPicture(ctx, m.Chat.ID, "welcome", language, msgs.welcome, keyboard)
}

// aboutData is the callback of the greeting's "How it works" button.
const aboutData = "about"

// sendAbout explains the product in three steps, with the link to the
// employers' workspace when this deployment has a public URL.
func (b *Bot) sendAbout(ctx context.Context, chatID int64, language string) error {
	workspace := ""
	if strings.HasPrefix(b.app.cfg.WebAppURL, "https://") {
		workspace = strings.TrimRight(b.app.cfg.WebAppURL, "/") + "/hr"
	}
	return b.sendPicture(ctx, chatID, "how", language, messagesFor(language).about(workspace), b.app.openAppKeyboard(language, appButton{label: "openApp"}))
}

// sendPicture sends one of the embedded pictures (assets/bot/<name>-<language>.jpg)
// with a caption. The first send uploads the file; later ones reuse Telegram's
// file id. If the picture can't be sent the text still goes out on its own.
func (b *Bot) sendPicture(ctx context.Context, chatID int64, name, language, caption string, markup *tg.InlineKeyboardMarkup) error {
	if language != "ru" {
		language = "en"
	}
	key := name + "-" + language
	photo := tg.Photo{Name: key + ".jpg"}
	if id, ok := b.pictures.Load(key); ok {
		photo.FileID = id.(string)
	} else if data, err := api.Assets.ReadFile("assets/bot/" + key + ".jpg"); err == nil {
		photo.Data = data
	} else {
		return b.api.SendMessage(ctx, chatID, caption, tg.SendOptions{ReplyMarkup: markup})
	}
	id, err := b.api.SendPhoto(ctx, chatID, photo, caption, tg.SendOptions{ReplyMarkup: markup})
	if err != nil {
		// A user who blocked the bot gets nothing either way; anything else falls back to text
		if tg.IsAPIError(err, 403) {
			return err
		}
		slog.Warn("bot: could not send the picture, sending text", "picture", key, "err", err)
		b.pictures.Delete(key)
		return b.api.SendMessage(ctx, chatID, caption, tg.SendOptions{ReplyMarkup: markup})
	}
	if id != "" {
		b.pictures.Store(key, id)
	}
	return nil
}

func (b *Bot) editCallbackText(ctx context.Context, q *tg.CallbackQuery, text string) {
	if q.Message == nil {
		return
	}
	if err := b.api.EditMessageText(ctx, q.Message.Chat.ID, q.Message.MessageID, text); err != nil {
		slog.Debug("bot: edit message", "err", err)
	}
}

func (b *Bot) onWebLoginConfirm(ctx context.Context, q *tg.CallbackQuery, loginID string) error {
	msgs := messagesFor(fromLanguage(&q.From))
	open, err := b.app.openWebLogin(ctx, loginID)
	if err != nil {
		return err
	}
	if !open {
		b.api.AnswerCallbackQuery(ctx, q.ID, "")
		b.editCallbackText(ctx, q, msgs.webLoginExpired)
		return nil
	}
	user, err := b.app.upsertTelegramUser(ctx, profileFromTelegram(&q.From))
	if err != nil {
		return err
	}
	if _, err := b.app.db.Exec(ctx, `UPDATE "WebLogin" SET "userId" = $2, "confirmedAt" = $3 WHERE "id" = $1`, loginID, user.ID, now()); err != nil {
		return err
	}
	b.api.AnswerCallbackQuery(ctx, q.ID, "")
	b.editCallbackText(ctx, q, msgs.webLoginDone)
	return nil
}

func profileFromTelegram(u *tg.User) tgProfile {
	p := tgProfile{ID: u.ID, FirstName: u.FirstName, LanguageCode: u.LanguageCode}
	if u.LastName != "" {
		p.LastName = strp(u.LastName)
	}
	if u.Username != "" {
		p.Username = strp(u.Username)
	}
	return p
}

// onCancel stops answering a vacancy's questions; the unfinished application is dropped.
func (b *Bot) onCancel(ctx context.Context, m *tg.Message) error {
	if m.From == nil {
		return nil
	}
	user, err := findUserByTelegram(ctx, b.app.db, m.From.ID)
	if err != nil {
		return err
	}
	language := fromLanguage(m.From)
	if user != nil {
		language = lang(user.Language)
	}
	msgs := messagesFor(language)
	var interview *activeInterview
	if user != nil {
		if interview, err = b.app.findActiveInterview(ctx, user.ID); err != nil {
			return err
		}
	}
	if interview == nil {
		return b.reply(ctx, m, msgs.nothingToCancel, nil)
	}
	if _, err := b.app.db.Exec(ctx, `DELETE FROM "VacancyApplication" WHERE "id" = $1`, interview.id); err != nil {
		return err
	}
	return b.reply(ctx, m, msgs.interviewCancelled(interview.title), nil)
}

// onModeration is a moderator's decision on reports: mod:<h|k>:<u|v>:<id>.
func (b *Bot) onModeration(ctx context.Context, q *tg.CallbackQuery, hide bool, kind, id string) error {
	if !b.app.cfg.IsModerator(q.From.ID) {
		return b.api.AnswerCallbackQuery(ctx, q.ID, "")
	}
	targetType := "vacancy"
	if kind == "u" {
		targetType = "user"
	}
	changed, err := b.app.resolveReports(ctx, targetType, id, hide)
	if err != nil {
		return err
	}
	language := fromLanguage(&q.From)
	if mod, _ := findUserByTelegram(ctx, b.app.db, q.From.ID); mod != nil {
		language = lang(mod.Language)
	}
	msgs := messagesFor(language)
	toast := msgs.modKept
	if hide {
		toast = msgs.modHidden
	}
	b.api.AnswerCallbackQuery(ctx, q.ID, toast)
	if q.Message != nil {
		b.api.RemoveReplyMarkup(ctx, q.Message.Chat.ID, q.Message.MessageID)
	}
	if hide && changed {
		b.app.notifyHiddenOwner(ctx, targetType, id)
	}
	return nil
}

func (b *Bot) onPreCheckout(ctx context.Context, q *tg.PreCheckoutQuery) error {
	userID, plan, ok := decodeInvoicePayload(q.InvoicePayload)
	if ok {
		var telegramID int64
		err := b.app.db.QueryRow(ctx, `SELECT "telegramId" FROM "User" WHERE "id" = $1`, userID).Scan(&telegramID)
		ok = err == nil && telegramID == q.From.ID && isValidCharge(plan, q.Currency, q.TotalAmount, b.app.cfg.IsAdmin(telegramID))
	}
	return b.api.AnswerPreCheckoutQuery(ctx, q.ID, ok, "This invoice is no longer valid, please open the plans page again.")
}

func (b *Bot) onPayment(ctx context.Context, m *tg.Message) error {
	p := m.SuccessfulPayment
	userID, plan, ok := decodeInvoicePayload(p.InvoicePayload)
	if !ok {
		slog.Error("bot: payment with unknown payload", "charge", p.TelegramPaymentChargeID)
		return nil
	}
	user, err := findUser(ctx, b.app.db, userID)
	if err != nil || user == nil {
		return err
	}
	language := lang(user.Language)

	res, err := b.app.applyPayment(ctx, userID, plan, p.TotalAmount, p.TelegramPaymentChargeID, p.SubscriptionExpirationDate > 0, p.SubscriptionExpirationDate)
	if err != nil || !res.applied {
		return err
	}
	if res.previousPlan != types.PlanFree && string(res.previousPlan) != plan {
		b.app.cancelSubscriptions(ctx, user.TelegramID, userID, plan, 3)
	}
	planName := "Max"
	if plan == "pro" {
		planName = "Pro"
	}
	until := formatDate(res.planUntil, language)
	msgs := messagesFor(language)
	text := msgs.planActivated(planName, until)
	if p.IsRecurring && !p.IsFirstRecurring {
		text = msgs.planRenewed(planName, until)
	}
	return b.reply(ctx, m, text, b.app.openAppKeyboard(language, appButton{label: "backToApp"}))
}

func (b *Bot) onVideoNote(ctx context.Context, m *tg.Message) error {
	user, err := findUserByTelegram(ctx, b.app.db, m.From.ID)
	if err != nil {
		return err
	}
	language := fromLanguage(m.From)
	if user != nil {
		language = lang(user.Language)
	}
	msgs := messagesFor(language)
	if user == nil {
		return b.reply(ctx, m, msgs.needApp, b.app.openAppKeyboard(language, appButton{label: "openApp"}))
	}
	// A face is personal data: store it only after the user accepted the policy
	if user.ConsentAt == nil {
		return b.reply(ctx, m, msgs.needConsent, b.app.openAppKeyboard(language, appButton{label: "openApp"}))
	}

	note := m.VideoNote
	stamp := strconv.FormatInt(time.Now().UnixMilli(), 10)

	// While a vacancy's questions are open, a video note is the next answer
	interview, err := b.app.findActiveInterview(ctx, user.ID)
	if err != nil {
		return err
	}
	// A note nobody asked for, from someone whose profile already has one, is
	// not a new intro until they say so: people also send notes by mistake
	if interview == nil && user.VideoNoteURL != nil && !b.expectsNote(m.From.ID) {
		b.heldNotes.Store(m.From.ID, heldNote{note: note, chatID: m.Chat.ID, messageID: m.MessageID, at: time.Now()})
		b.react(ctx, m, "😍")
		return b.reply(ctx, m, pick(msgs.noteCompliments)+"\n\n"+msgs.noteAsk, &tg.InlineKeyboardMarkup{InlineKeyboard: [][]tg.InlineKeyboardButton{{
			{Text: msgs.noteReplace, CallbackData: noteReplaceData},
			{Text: msgs.noteKeep, CallbackData: noteKeepData},
		}}})
	}
	load := b.startLoader(ctx, m, msgs.loaderWatching)
	if interview != nil {
		load.step(ctx, msgs.loaderSaving)
		next, err := b.saveInterviewAnswer(ctx, user.ID, interview, note, stamp)
		if err != nil {
			slog.Error("bot: interview answer failed", "err", err)
			return load.fail(ctx, msgs.processingFailed)
		}
		if next >= 0 {
			// The loader becomes a receipt; the next question is a message of its own
			if err := load.done(ctx, msgs.answerSaved(next, len(interview.questions)), nil); err != nil {
				slog.Error("bot: reply", "err", err)
			}
			return b.reply(ctx, m, msgs.interviewQuestion(interview.title, next+1, len(interview.questions), interview.questions[next]), nil)
		}
		if err := load.done(ctx, msgs.interviewDone(interview.title), b.app.openAppKeyboard(language, appButton{label: "backToApp"})); err != nil {
			slog.Error("bot: reply", "err", err)
		}
		// Transcription, scoring and the owner's message take a few seconds; the candidate is done
		go func() {
			if err := b.app.submitInterview(context.WithoutCancel(ctx), interview.id, b.app.ai != nil); err != nil {
				slog.Error("bot: interview submit failed", "err", err)
			}
		}()
		return nil
	}

	return b.saveIntroNote(ctx, user, note, load, language)
}

// onNoteDecision answers "replace / keep" under a note that was sent unasked.
func (b *Bot) onNoteDecision(ctx context.Context, q *tg.CallbackQuery, replace bool) error {
	if err := b.api.AnswerCallbackQuery(ctx, q.ID, ""); err != nil {
		slog.Debug("bot: answer callback", "err", err)
	}
	user, err := findUserByTelegram(ctx, b.app.db, q.From.ID)
	if err != nil || user == nil || q.Message == nil {
		return err
	}
	language := lang(user.Language)
	msgs := messagesFor(language)
	held, ok := b.heldNotes.LoadAndDelete(q.From.ID)
	answer := msgs.noteKept
	switch {
	case !replace:
	case !ok || time.Since(held.(heldNote).at) > noteWindow:
		answer = msgs.noteGone
	default:
		answer = msgs.noteReplacing
	}
	if err := b.api.EditMessageText(ctx, q.Message.Chat.ID, q.Message.MessageID, answer); err != nil {
		slog.Debug("bot: edit note question", "err", err)
	}
	if answer != msgs.noteReplacing {
		return nil
	}
	h := held.(heldNote)
	load := b.startLoader(ctx, &tg.Message{MessageID: h.messageID, Chat: tg.Chat{ID: h.chatID}}, msgs.loaderWatching)
	return b.saveIntroNote(ctx, user, h.note, load, language)
}

// saveIntroNote copies a video note into storage and makes it the profile's intro.
func (b *Bot) saveIntroNote(ctx context.Context, user *userRow, note *tg.VideoNote, load *loader, language string) error {
	msgs := messagesFor(language)
	stamp := strconv.FormatInt(time.Now().UnixMilli(), 10)
	video, err := b.api.Download(ctx, note.FileID)
	if err != nil {
		slog.Error("bot: video note download failed", "err", err)
		return load.fail(ctx, msgs.processingFailed)
	}
	load.step(ctx, msgs.loaderSaving)
	videoURL, err := b.app.s3.Upload(ctx, video, "video-notes/"+user.ID+"-"+stamp+".mp4", "video/mp4")
	if err != nil {
		slog.Error("bot: video note upload failed", "err", err)
		return load.fail(ctx, msgs.processingFailed)
	}
	var thumbURL *string
	if note.Thumbnail != nil {
		if thumb, err := b.api.Download(ctx, note.Thumbnail.FileID); err != nil {
			slog.Error("bot: thumbnail download failed", "err", err)
		} else if url, err := b.app.s3.Upload(ctx, thumb, "video-notes/"+user.ID+"-"+stamp+".jpg", "image/jpeg"); err == nil {
			thumbURL = &url
		}
	}
	s := &setter{}
	s.set("videoNoteUrl", videoURL)
	s.set("videoNoteThumbUrl", thumbURL)
	s.set("videoNoteDuration", note.Duration)
	s.set("verifiedAt", now())
	// The first video note doubles as the avatar until the user uploads one
	if user.ThumbnailURL == nil {
		s.set("thumbnailUrl", thumbURL)
	}
	if _, err := updateUser(ctx, b.app.db, user.ID, s); err != nil {
		slog.Error("bot: video note save failed", "err", err)
		return load.fail(ctx, msgs.processingFailed)
	}
	return load.done(ctx, msgs.videoNoteSaved, b.app.openAppKeyboard(language, appButton{label: "backToApp"}))
}

func (b *Bot) saveInterviewAnswer(ctx context.Context, userID string, it *activeInterview, note *tg.VideoNote, stamp string) (int, error) {
	index := it.nextQuestion()
	if index < 0 {
		index = 0
	}
	video, err := b.api.Download(ctx, note.FileID)
	if err != nil {
		return -1, err
	}
	videoURL, err := b.app.s3.Upload(ctx, video, "answers/"+userID+"-"+stamp+".mp4", "video/mp4")
	if err != nil {
		return -1, err
	}
	var thumbURL *string
	if note.Thumbnail != nil {
		if thumb, err := b.api.Download(ctx, note.Thumbnail.FileID); err == nil {
			if url, err := b.app.s3.Upload(ctx, thumb, "answers/"+userID+"-"+stamp+".jpg", "image/jpeg"); err == nil {
				thumbURL = &url
			}
		}
	}
	return b.app.saveAnswer(ctx, it.id, index, len(it.questions), videoURL, thumbURL, note.Duration)
}

// ── outgoing messages ───────────────────────────────────────────────────────

// notifyUser messages a user from the bot, with a button into the app. Best
// effort: people who never started the bot or blocked it just don't get it.
func (a *App) notifyUser(ctx context.Context, telegramID int64, language string, text func(*botStrings) string, button *appButton) {
	if a.bot == nil || ctx.Value(quietKey{}) != nil {
		return
	}
	language = lang(language)
	opts := tg.SendOptions{DisableLinkPreview: true}
	if button != nil {
		opts.ReplyMarkup = a.openAppKeyboard(language, *button)
	}
	if err := a.bot.api.SendMessage(ctx, telegramID, text(messagesFor(language)), opts); err != nil {
		// 403: blocked the bot; 400: chat not found (never started it, or seeded test users)
		if tg.IsAPIError(err, 403, 400) {
			return
		}
		slog.Error("bot: notify failed", "err", err)
	}
}

// sendVideoNoteRequest asks the user, in their language, to record a video note in the bot chat.
func (a *App) sendVideoNoteRequest(ctx context.Context, telegramID int64, language string) error {
	if a.bot == nil {
		return fmt.Errorf("bot_unavailable")
	}
	language = lang(language)
	// Whether or not the message gets through, the person is on their way to the bot to record
	a.bot.awaitingNote.Store(telegramID, time.Now())
	return a.bot.api.SendMessage(ctx, telegramID, messagesFor(language).requestVideoNote,
		tg.SendOptions{ReplyMarkup: a.openAppKeyboard(language, appButton{label: "openApp"})})
}

// createPlanInvoice is a Stars invoice link for a 30-day auto-renewing plan.
// `admin` sells it at the admin price (see adminPriceStars).
func (a *App) createPlanInvoice(ctx context.Context, userID, language, plan string, admin bool) (string, error) {
	if a.bot == nil {
		return "", fmt.Errorf("bot_unavailable")
	}
	m := messagesFor(lang(language))
	stars := planPrice(plan, admin)
	return a.bot.api.CreateInvoiceLink(ctx, m.invoiceTitle[plan], m.invoiceDescription[plan], encodeInvoicePayload(userID, plan), "XTR",
		[]tg.LabeledPrice{{Label: m.invoiceTitle[plan], Amount: stars}}, subscriptionPeriodSeconds)
}

// sendInterviewQuestion asks one of a vacancy's questions in the candidate's chat (n is 0-based).
func (a *App) sendInterviewQuestion(ctx context.Context, telegramID int64, language, title string, questions []string, n int) error {
	if a.bot == nil {
		return nil
	}
	return a.bot.api.SendMessage(ctx, telegramID, messagesFor(lang(language)).interviewQuestion(title, n+1, len(questions), questions[n]), tg.SendOptions{})
}

// notifyHiddenOwner tells the owner that moderation hid their profile or vacancy.
func (a *App) notifyHiddenOwner(ctx context.Context, targetType, id string) {
	var telegramID int64
	var language, title string
	if targetType == "user" {
		if err := a.db.QueryRow(ctx, `SELECT "telegramId", "language" FROM "User" WHERE "id" = $1`, id).Scan(&telegramID, &language); err != nil {
			return
		}
		a.notifyUser(ctx, telegramID, language, func(m *botStrings) string { return m.profileHidden(a.cfg.SupportContact) }, nil)
		return
	}
	err := a.db.QueryRow(ctx, `SELECT v."title", u."telegramId", u."language" FROM "Vacancy" v JOIN "User" u ON u."id" = v."userId" WHERE v."id" = $1`, id).
		Scan(&title, &telegramID, &language)
	if err != nil {
		return
	}
	a.notifyUser(ctx, telegramID, language, func(m *botStrings) string { return m.vacancyHidden(title, a.cfg.SupportContact) }, nil)
}

type reportNotice struct {
	targetType, targetID, reason string
	comment                      *string
	openReports                  int
	autoHidden                   bool
}

// notifyModerators sends a new report to every moderator with Open / Hide /
// Keep buttons. A report that auto-hid its target also tells the owner.
func (a *App) notifyModerators(ctx context.Context, r reportNotice) {
	if r.autoHidden {
		a.notifyHiddenOwner(ctx, r.targetType, r.targetID)
	}
	if a.bot == nil || len(a.cfg.ModeratorIDs) == 0 {
		return
	}
	kind := "v"
	var userName, userHandle *string
	var vacancyTitle string
	var err error
	if r.targetType == "user" {
		kind = "u"
		err = a.db.QueryRow(ctx, `SELECT "name", "tgUsername" FROM "User" WHERE "id" = $1`, r.targetID).Scan(&userName, &userHandle)
	} else {
		err = a.db.QueryRow(ctx, `SELECT "title" FROM "Vacancy" WHERE "id" = $1`, r.targetID).Scan(&vacancyTitle)
	}
	if err != nil {
		return
	}

	langOf := map[string]string{}
	ids := make([]int64, 0, len(a.cfg.ModeratorIDs))
	for _, id := range a.cfg.ModeratorIDs {
		n, _ := strconv.ParseInt(id, 10, 64)
		ids = append(ids, n)
	}
	if rows, err := a.db.Query(ctx, `SELECT "telegramId", "language" FROM "User" WHERE "telegramId" = ANY($1)`, ids); err == nil {
		for rows.Next() {
			var id int64
			var l string
			if rows.Scan(&id, &l) == nil {
				langOf[strconv.FormatInt(id, 10)] = l
			}
		}
		rows.Close()
	}

	for i, modID := range a.cfg.ModeratorIDs {
		language := "ru"
		if l, ok := langOf[modID]; ok {
			language = lang(l)
		}
		m := messagesFor(language)
		var what string
		if r.targetType == "user" {
			var parts []string
			if userName != nil && *userName != "" {
				parts = append(parts, *userName)
			}
			if userHandle != nil && *userHandle != "" {
				parts = append(parts, "@"+*userHandle)
			}
			name := strings.Join(parts, " ")
			if name == "" {
				name = r.targetID
			}
			what = m.modTargetUser(name)
		} else {
			what = m.modTargetVacancy(vacancyTitle)
		}
		keyboard := &tg.InlineKeyboardMarkup{}
		if strings.HasPrefix(a.cfg.WebAppURL, "https://") {
			path := "/vacancy/" + r.targetID
			if r.targetType == "user" {
				path = "/user/" + r.targetID
			}
			keyboard.InlineKeyboard = append(keyboard.InlineKeyboard, []tg.InlineKeyboardButton{
				{Text: m.modOpen, WebApp: &tg.WebAppInfo{URL: strings.TrimRight(a.cfg.WebAppURL, "/") + path}},
			})
		}
		keyboard.InlineKeyboard = append(keyboard.InlineKeyboard, []tg.InlineKeyboardButton{
			{Text: m.modHide, CallbackData: "mod:h:" + kind + ":" + r.targetID},
			{Text: m.modKeep, CallbackData: "mod:k:" + kind + ":" + r.targetID},
		})
		text := m.modReport(what, m.modReasons[r.reason], r.comment, r.openReports, r.autoHidden)
		if err := a.bot.api.SendMessage(ctx, ids[i], text, tg.SendOptions{ReplyMarkup: keyboard}); err != nil {
			slog.Error("bot: could not notify moderator", "id", modID, "err", err)
		}
	}
}

// openWebLogin reports whether a web login is still waiting for confirmation.
func (a *App) openWebLogin(ctx context.Context, id string) (bool, error) {
	var created time.Time
	var confirmed *time.Time
	err := a.db.QueryRow(ctx, `SELECT "createdAt", "confirmedAt" FROM "WebLogin" WHERE "id" = $1`, id).Scan(&created, &confirmed)
	if err != nil {
		if isNoRows(err) {
			return false, nil
		}
		return false, err
	}
	return confirmed == nil && created.After(time.Now().Add(-webLoginTTL)), nil
}
