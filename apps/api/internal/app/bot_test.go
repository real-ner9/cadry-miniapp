package app

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"slices"
	"strings"
	"testing"
	"time"

	api "github.com/real-ner9/cadry-miniapp/apps/api"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/storage"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/tg"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// The bot gets synthetic Telegram updates; Bot API calls go to an in-process
// fake that records them, the file download serves the bundled sample video,
// Postgres and S3 are the real dev services.

func botApp(t *testing.T) (*App, *fakeTelegram, []byte) {
	sample, err := api.Samples.ReadFile("samples/dev-video-note.mp4")
	if err != nil {
		t.Fatal(err)
	}
	loaderMinShow = 0
	fake := newFakeTelegram(t, sample)
	return newTestApp(t, fake), fake, sample
}

func message(tgID int64, language string, m tg.Message) tg.Update {
	m.MessageID, m.Date = 1, time.Now().Unix()
	m.Chat = tg.Chat{ID: tgID, Type: "private"}
	m.From = &tg.User{ID: tgID, FirstName: "Note", LanguageCode: language}
	return tg.Update{UpdateID: time.Now().UnixNano(), Message: &m}
}

func command(tgID int64, language, text string) tg.Update {
	cmd := strings.Fields(text)[0]
	return message(tgID, language, tg.Message{Text: text, Entities: []tg.MessageEntity{{Type: "bot_command", Offset: 0, Length: len(cmd)}}})
}

func videoNote(tgID int64, language, fileID string, withThumb bool) tg.Update {
	note := &tg.VideoNote{FileID: fileID, FileUniqueID: fileID + "u", Length: 384, Duration: 6}
	if withThumb {
		note.Thumbnail = &tg.PhotoSize{FileID: "th-" + fileID, FileUniqueID: "th", Width: 384, Height: 384}
	}
	return message(tgID, language, tg.Message{VideoNote: note})
}

func callback(fromID int64, data string) tg.Update {
	return tg.Update{UpdateID: time.Now().UnixNano(), CallbackQuery: &tg.CallbackQuery{
		ID: "cq1", From: tg.User{ID: fromID, FirstName: "Mod", Username: "hana_hr", LanguageCode: "en"}, ChatInstance: "ci", Data: data,
		Message: &tg.Message{MessageID: 5, Chat: tg.Chat{ID: fromID, Type: "private"}, Text: "report"},
	}}
}

func TestBotOnboardingMessages(t *testing.T) {
	a, fake, sample := botApp(t)
	ctx := context.Background()
	const tgID = 900003
	deleteTelegramUsers(t, a, tgID)
	t.Cleanup(func() { deleteTelegramUsers(t, a, tgID) })

	// /start greets in the user's language: the banner, an open-app button and "How it works"
	a.bot.handle(ctx, command(tgID, "ru", "/start"))
	if s := fake.byMethod("sendPhoto"); len(s) != 1 || s[0]["caption"] != botRU.welcome || s[0]["photo"] != "upload:welcome-ru.jpg" ||
		!strings.Contains(markup(s[0]), "web_app") || !strings.Contains(markup(s[0]), `"callback_data":"about"`) {
		t.Fatalf("start: %v", s)
	}
	// the second greeting reuses Telegram's file id instead of uploading again
	fake.reset()
	a.bot.handle(ctx, command(tgID, "ru", "/start"))
	if s := fake.byMethod("sendPhoto"); len(s) != 1 || s[0]["photo"] != "photo-file-id" {
		t.Fatalf("start again: %v", s)
	}

	// a vacancy link from a chat that points at nothing says so instead of greeting
	fake.reset()
	a.bot.handle(ctx, command(tgID, "ru", "/start v_nosuchvacancy000"))
	if s := fake.sent(); len(s) != 1 || s[0]["text"] != botRU.vacancyGone {
		t.Fatalf("vacancy link: %v", s)
	}

	// "How it works" (the button and /about) explains the flow with the workspace link
	fake.reset()
	a.bot.handle(ctx, callback(tgID, "about"))
	a.bot.handle(ctx, command(tgID, "en", "/about"))
	s := fake.byMethod("sendPhoto")
	if len(s) != 2 || s[0]["photo"] != "upload:how-en.jpg" || s[1]["photo"] != "photo-file-id" ||
		!strings.Contains(s[1]["caption"].(string), "/hr") || len(fake.byMethod("answerCallbackQuery")) != 1 {
		t.Fatalf("about: %v", s)
	}

	// unknown senders are asked to open the app first, nothing is downloaded
	fake.reset()
	a.bot.handle(ctx, videoNote(tgID, "ru", "vn1", true))
	if s := fake.sent(); s[0]["text"] != botRU.needApp || len(fake.byMethod("getFile")) != 0 {
		t.Fatalf("unknown: %v", s)
	}

	// users who haven't accepted the terms are asked to first
	fake.reset()
	createUser(t, a, tgID, "Note", map[string]any{"language": "en"})
	a.bot.handle(ctx, videoNote(tgID, "ru", "vn1", true))
	if s := fake.sent(); s[0]["text"] != botEN.needConsent || len(fake.byMethod("getFile")) != 0 {
		t.Fatalf("consent: %v", s)
	}
	deleteTelegramUsers(t, a, tgID)

	// a known user's video note is stored, with the back-to-app button
	fake.reset()
	id := createUser(t, a, tgID, "Note", map[string]any{"tgUsername": "note_test", "language": "en", "consentAt": now(), "consentVersion": types.LegalVersion})
	a.bot.handle(ctx, videoNote(tgID, "ru", "vn1", true))
	u, _ := findUser(ctx, a.db, id)
	if u.VerifiedAt == nil || !strings.HasPrefix(deref(u.VideoNoteURL), "/api/media/video-notes/") || !strings.HasSuffix(deref(u.VideoNoteThumbURL), ".jpg") ||
		*u.VideoNoteDuration != 6 || deref(u.ThumbnailURL) != deref(u.VideoNoteThumbURL) {
		t.Fatalf("stored: %+v", u)
	}
	// the loader: a reaction on the note, a status line, then the answer in its place
	if s := fake.sent(); len(s) != 1 || s[0]["text"] != "🌑 "+botEN.loaderWatching {
		t.Fatalf("loader: %v", s)
	}
	if r := fake.byMethod("setMessageReaction"); len(r) != 2 || len(fake.byMethod("sendChatAction")) == 0 {
		t.Fatalf("reactions: %v", r)
	}
	if s := fake.byMethod("editMessageText"); s[len(s)-1]["text"] != botEN.videoNoteSaved || !strings.Contains(markup(s[len(s)-1]), a.cfg.WebAppURL) {
		t.Fatalf("saved reply: %v", s)
	}
	stored, err := a.s3.Download(ctx, storage.KeyFromMediaURL(*u.VideoNoteURL))
	if err != nil || !bytes.Equal(stored, sample) {
		t.Fatal("the object should land in the bucket")
	}

	// a second note nobody asked for doesn't replace the intro: the bot asks first
	fake.reset()
	a.bot.handle(ctx, videoNote(tgID, "ru", "vn2", true))
	again, _ := findUser(ctx, a.db, id)
	if s := fake.sent(); len(s) != 1 || !strings.HasSuffix(s[0]["text"].(string), "\n\n"+botEN.noteAsk) || len(fake.byMethod("setMessageReaction")) != 1 || !strings.Contains(markup(s[0]), noteReplaceData) ||
		len(fake.byMethod("getFile")) != 0 || deref(again.VideoNoteURL) != deref(u.VideoNoteURL) {
		t.Fatalf("unasked note: %v", s)
	}
	// "keep" leaves it alone, and the held note is forgotten
	a.bot.handle(ctx, callback(tgID, noteKeepData))
	a.bot.handle(ctx, callback(tgID, noteReplaceData))
	again, _ = findUser(ctx, a.db, id)
	if s := fake.byMethod("editMessageText"); len(s) != 2 || s[0]["text"] != botEN.noteKept || s[1]["text"] != botEN.noteGone ||
		deref(again.VideoNoteURL) != deref(u.VideoNoteURL) {
		t.Fatalf("keep: %v", s)
	}
	// "replace" saves it
	fake.reset()
	a.bot.handle(ctx, videoNote(tgID, "ru", "vn2", true))
	a.bot.handle(ctx, callback(tgID, noteReplaceData))
	again, _ = findUser(ctx, a.db, id)
	if deref(again.VideoNoteURL) == deref(u.VideoNoteURL) || len(fake.byMethod("getFile")) == 0 {
		t.Fatalf("replace: %v", fake.byMethod("editMessageText"))
	}
	// asked by the app ("record again"), the next note is saved without a question
	fake.reset()
	if err := a.sendVideoNoteRequest(ctx, tgID, "en"); err != nil {
		t.Fatal(err)
	}
	a.bot.handle(ctx, videoNote(tgID, "ru", "vn3", true))
	asked, _ := findUser(ctx, a.db, id)
	if deref(asked.VideoNoteURL) == deref(again.VideoNoteURL) {
		t.Fatalf("asked note: %v", fake.sent())
	}

	// a regular video is not a video note
	fake.reset()
	a.bot.handle(ctx, message(tgID, "ru", tg.Message{Video: &tg.Video{FileID: "v1", Duration: 5}}))
	if s := fake.sent(); s[0]["text"] != botRU.notVideoNote {
		t.Fatalf("video: %v", s)
	}

	// anything else gets the hint and the open-app button
	fake.reset()
	a.bot.handle(ctx, message(tgID, "ru", tg.Message{Text: "hello"}))
	// a voice message gets a like and one of the canned lines
	fake.reset()
	a.bot.handle(ctx, message(tgID, "ru", tg.Message{Voice: &tg.Attachment{FileID: "voice1"}}))
	if s, r := fake.sent(), fake.byMethod("setMessageReaction"); len(s) != 1 || !slices.Contains(botRU.voiceReplies, s[0]["text"].(string)) || len(r) != 1 {
		t.Fatalf("voice: %v %v", s, r)
	}
	fake.reset()
	a.bot.handle(ctx, message(tgID, "ru", tg.Message{Text: "hello"}))
	if s := fake.sent(); s[0]["text"] != botRU.fallback {
		t.Fatalf("fallback: %v", s)
	}

	// /paysupport answers with the contact
	fake.reset()
	a.bot.handle(ctx, command(tgID, "en", "/paysupport"))
	if s := fake.sent(); !strings.Contains(s[0]["text"].(string), "@") {
		t.Fatalf("paysupport: %v", s)
	}
}

func TestBotStarsPayments(t *testing.T) {
	a, fake, _ := botApp(t)
	ctx := context.Background()
	const tgID = 900007
	deleteTelegramUsers(t, a, tgID)
	t.Cleanup(func() {
		mustExec(t, a, `DELETE FROM "Payment" WHERE "telegramChargeId" LIKE 'go-test-charge-%'`)
		deleteTelegramUsers(t, a, tgID)
	})
	id := createUser(t, a, tgID, "Payer", map[string]any{"language": "en"})
	price := types.Limits[types.PlanPro].PriceStars
	payload := encodeInvoicePayload(id, "pro")

	preCheckout := func(payload string, amount int) bool {
		fake.reset()
		a.bot.handle(ctx, tg.Update{UpdateID: 1, PreCheckoutQuery: &tg.PreCheckoutQuery{ID: "pcq1", From: tg.User{ID: tgID, FirstName: "Payer"}, Currency: "XTR", TotalAmount: amount, InvoicePayload: payload}})
		answers := fake.byMethod("answerPreCheckoutQuery")
		return len(answers) == 1 && answers[0]["ok"] == true
	}
	// approves a checkout only for the payer, the right plan price and Stars
	if !preCheckout(payload, price) || preCheckout(payload, 1) || preCheckout(encodeInvoicePayload("someone-else", "pro"), price) {
		t.Fatal("pre-checkout decisions")
	}

	paid := func(charge string, expires int64, recurring bool) {
		fake.reset()
		a.bot.handle(ctx, message(tgID, "en", tg.Message{SuccessfulPayment: &tg.SuccessfulPayment{
			Currency: "XTR", TotalAmount: price, InvoicePayload: payload, TelegramPaymentChargeID: charge,
			SubscriptionExpirationDate: expires, IsRecurring: recurring,
		}}))
	}
	planUntil := func() (string, time.Time) {
		var plan string
		var until time.Time
		a.db.QueryRow(ctx, `SELECT "plan", "planUntil" FROM "User" WHERE "id" = $1`, id).Scan(&plan, &until)
		return plan, until
	}

	// activates the plan once per charge
	paid("go-test-charge-1", 0, false)
	plan, first := planUntil()
	if plan != "pro" || time.Until(first) < 29*24*time.Hour+22*time.Hour {
		t.Fatalf("activated: %s until %v", plan, first)
	}
	if s := fake.sent(); len(s) != 1 || !strings.Contains(s[0]["text"].(string), "Pro") {
		t.Fatalf("activation message: %v", s)
	}
	// Telegram may redeliver an update: no double extension
	paid("go-test-charge-1", 0, false)
	if _, again := planUntil(); !again.Equal(first) {
		t.Fatal("redelivery extended the plan")
	}
	// a renewal carries Telegram's own expiry date, which wins
	expires := time.Now().Unix() + 60*86400
	paid("go-test-charge-2", expires, true)
	if _, renewed := planUntil(); renewed.Unix() != expires {
		t.Fatalf("renewal: %v want %d", renewed, expires)
	}
	if n, _ := a.count(ctx, `SELECT count(*) FROM "Payment" WHERE "userId" = $1`, id); n != 2 {
		t.Fatalf("payments: %d", n)
	}
}

func TestBotModeration(t *testing.T) {
	a, fake, _ := botApp(t)
	ctx := context.Background()
	const modID, targetTG = 900099, 900098
	a.cfg.ModeratorIDs = append(a.cfg.ModeratorIDs, strconv.Itoa(modID))
	deleteTelegramUsers(t, a, targetTG)
	t.Cleanup(func() { deleteTelegramUsers(t, a, targetTG) })
	target := createUser(t, a, targetTG, "Target", map[string]any{"onboarded": true})
	hidden := func() bool {
		var at *time.Time
		a.db.QueryRow(ctx, `SELECT "hiddenAt" FROM "User" WHERE "id" = $1`, target).Scan(&at)
		return at != nil
	}

	// decisions from people who aren't moderators are ignored
	a.bot.handle(ctx, callback(123, "mod:h:u:"+target))
	if hidden() {
		t.Fatal("non-moderator hid a profile")
	}

	// a moderator's tap hides and tells the owner
	fake.reset()
	a.bot.handle(ctx, callback(modID, "mod:h:u:"+target))
	if !hidden() {
		t.Fatal("not hidden")
	}
	if ans := fake.byMethod("answerCallbackQuery"); len(ans) == 0 || ans[0]["text"] != botEN.modHidden {
		t.Fatalf("toast: %v", ans)
	}
	notifiedOwner := false
	for _, s := range fake.sent() {
		if s["chat_id"] == float64(targetTG) {
			notifiedOwner = true
		}
	}
	if !notifiedOwner {
		t.Fatal("owner not told")
	}

	// keep restores the profile
	a.bot.handle(ctx, callback(modID, "mod:k:u:"+target))
	if hidden() {
		t.Fatal("keep should restore")
	}
}

func TestBotInterview(t *testing.T) {
	a, fake, _ := botApp(t)
	ctx := context.Background()
	const candidateTG, ownerTG = 900097, 900096
	deleteTelegramUsers(t, a, candidateTG, ownerTG)
	t.Cleanup(func() { deleteTelegramUsers(t, a, candidateTG, ownerTG) })
	owner := createUser(t, a, ownerTG, "Owner", map[string]any{"onboarded": true})
	candidate := createUser(t, a, candidateTG, "Cand", map[string]any{"language": "en", "onboarded": true, "consentAt": now(), "consentVersion": types.LegalVersion})
	vacancyID := newID()
	mustExec(t, a, `INSERT INTO "Vacancy" ("id", "userId", "title", "description", "questions") VALUES ($1, $2, 'React dev', 'x', $3)`,
		vacancyID, owner, []string{"What did you ship?", "Why us?"})
	appID, err := a.startInterview(ctx, vacancyID, candidate)
	if err != nil {
		t.Fatal(err)
	}

	// video notes become answers; the next question follows
	a.bot.handle(ctx, videoNote(candidateTG, "en", "a1", false))
	if e := fake.byMethod("editMessageText"); e[len(e)-1]["text"] != botEN.answerSaved(1, 2) {
		t.Fatalf("receipt: %v", e)
	}
	if s := fake.sent(); s[len(s)-1]["text"] != botEN.interviewQuestion("React dev", 2, 2, "Why us?") {
		t.Fatalf("next question: %v", s)
	}
	if u, _ := findUser(ctx, a.db, candidate); u.VideoNoteURL != nil {
		t.Fatal("the profile intro must stay untouched while answering")
	}
	fake.reset()
	a.bot.handle(ctx, videoNote(candidateTG, "en", "a2", false))
	if s := fake.byMethod("editMessageText"); s[len(s)-1]["text"] != botEN.interviewDone("React dev") {
		t.Fatalf("done: %v", s)
	}

	// submission (transcripts, count) runs after the reply
	deadline := time.Now().Add(10 * time.Second)
	for {
		var status string
		a.db.QueryRow(ctx, `SELECT "status" FROM "VacancyApplication" WHERE "id" = $1`, appID).Scan(&status)
		n, _ := a.count(ctx, `SELECT count(*) FROM "InterviewAnswer" WHERE "applicationId" = $1 AND "transcript" = 'I shipped a payments app in React'`, appID)
		if status == "submitted" && n == 2 {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("not submitted: status %s, transcripts %d", status, n)
		}
		time.Sleep(100 * time.Millisecond)
	}
	if n, _ := a.count(ctx, `SELECT "applicationCount" FROM "Vacancy" WHERE "id" = $1`, vacancyID); n != 1 {
		t.Fatalf("count %d", n)
	}

	// /cancel drops an unfinished interview
	if _, err := a.startInterview(ctx, vacancyID, candidate); err != nil {
		t.Fatal(err)
	}
	fake.reset()
	a.bot.handle(ctx, command(candidateTG, "en", "/cancel"))
	if s := fake.sent(); s[0]["text"] != botEN.interviewCancelled("React dev") {
		t.Fatalf("cancel: %v", s)
	}
	if n, _ := a.count(ctx, `SELECT count(*) FROM "VacancyApplication" WHERE "vacancyId" = $1 AND "userId" = $2`, vacancyID, candidate); n != 0 {
		t.Fatal("application left behind")
	}
}

func TestBotWebLogin(t *testing.T) {
	a, fake, _ := botApp(t)
	ctx := context.Background()
	const userTG = 900095
	const loginID = "e2e-login-abcdefghijklmnopqrst"
	deleteTelegramUsers(t, a, userTG)
	mustExec(t, a, `DELETE FROM "WebLogin" WHERE "id" = $1`, loginID)
	mustExec(t, a, `INSERT INTO "WebLogin" ("id") VALUES ($1)`, loginID)
	t.Cleanup(func() {
		mustExec(t, a, `DELETE FROM "WebLogin" WHERE "id" = $1`, loginID)
		deleteTelegramUsers(t, a, userTG)
	})
	server := httptest.NewServer(a.Handler())
	defer server.Close()
	poll := func() (int, map[string]any) {
		res, err := http.Get(server.URL + "/api/auth/web/" + loginID)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var body struct {
			Data map[string]any `json:"data"`
		}
		json.NewDecoder(res.Body).Decode(&body)
		return res.StatusCode, body.Data
	}
	start := func() tg.Update {
		u := command(userTG, "en", "/start login_"+loginID)
		u.Message.From = &tg.User{ID: userTG, FirstName: "Hana", Username: "hana_hr", LanguageCode: "en"}
		return u
	}

	// asks to confirm with a wl: button
	a.bot.handle(ctx, start())
	if s := fake.sent(); s[0]["text"] != botEN.webLoginConfirm || !strings.Contains(markup(s[0]), "wl:"+loginID) {
		t.Fatalf("confirm: %v", s)
	}
	if _, data := poll(); data["status"] != "pending" {
		t.Fatalf("pending: %v", data)
	}

	// the tap signs the browser in and creates the account if needed
	u := callback(userTG, "wl:"+loginID)
	u.CallbackQuery.From.FirstName = "Hana"
	a.bot.handle(ctx, u)
	edited := false
	for _, e := range fake.byMethod("editMessageText") {
		if e["text"] == botEN.webLoginDone {
			edited = true
		}
	}
	if !edited {
		t.Fatal("the confirmation message should change")
	}
	status, data := poll()
	user, _ := data["user"].(map[string]any)
	if status != 200 || data["status"] != "confirmed" || data["token"] == "" || user["tgUsername"] != "hana_hr" || user["tgFirstName"] != "Hana" {
		t.Fatalf("confirmed: %d %v", status, data)
	}
	// one exchange per link
	if status, _ := poll(); status != 404 {
		t.Fatalf("second exchange: %d", status)
	}

	// an unknown or used link is refused
	fake.reset()
	a.bot.handle(ctx, start())
	if s := fake.sent(); s[0]["text"] != botEN.webLoginExpired {
		t.Fatalf("expired: %v", s)
	}
}

func TestCommandParsing(t *testing.T) {
	b := &Bot{me: &tg.User{Username: "cadry_test_bot"}}
	cases := []struct{ text, cmd, arg string }{
		{"/start", "start", ""},
		{"/start login_abc", "start", "login_abc"},
		{"/start@cadry_test_bot x", "start", "x"},
		{"/start@other_bot", "", ""},
		{"hello /start", "", ""},
	}
	for _, c := range cases {
		m := &tg.Message{Text: c.text}
		if strings.HasPrefix(c.text, "/") {
			m.Entities = []tg.MessageEntity{{Type: "bot_command", Length: len(strings.Fields(c.text)[0])}}
		}
		if cmd, arg := b.command(m); cmd != c.cmd || arg != c.arg {
			t.Errorf("%q: got %q %q", c.text, cmd, arg)
		}
	}
}

// A contact request in the bot chat: "Reply" opens contacts and tells the sender, "Not interested" is silent.
func TestBotContactRequest(t *testing.T) {
	a, fake, _ := botApp(t)
	ctx := context.Background()
	const hrTG, candTG = 900041, 900042
	deleteTelegramUsers(t, a, hrTG, candTG)
	t.Cleanup(func() { deleteTelegramUsers(t, a, hrTG, candTG) })
	hr := createUser(t, a, hrTG, "Hana", map[string]any{"tgUsername": "hana_hr", "name": "Hana", "title": "Recruiter", "language": "en", "onboarded": true})
	cand := createUser(t, a, candTG, "Cody", map[string]any{"tgUsername": "cody_dev", "name": "Cody", "language": "en", "onboarded": true})
	request := func() string {
		mustExec(t, a, `DELETE FROM "ContactRequest" WHERE "fromId" = $1`, hr)
		id := newID()
		mustExec(t, a, `INSERT INTO "ContactRequest" ("id", "fromId", "toId", "message", "createdAt", "updatedAt") VALUES ($1, $2, $3, 'Hi', $4, $4)`, id, hr, cand, now())
		return id
	}
	status := func(id string) (s string) {
		a.db.QueryRow(ctx, `SELECT "status" FROM "ContactRequest" WHERE "id" = $1`, id).Scan(&s)
		return
	}

	// nothing is visible before an answer
	if open := a.openContacts(ctx, hr, []string{cand}); len(open) != 0 {
		t.Fatalf("closed by default: %v", open)
	}
	// the request shows who asks and the two answers
	id := request()
	hrRow, _ := findUser(ctx, a.db, hr)
	candRow, _ := findUser(ctx, a.db, cand)
	a.notifyContactRequest(ctx, contactNotice{id: id, from: hrRow, to: candRow, vacancy: "Go dev", message: "Hi"})
	if s := fake.sent(); len(s) != 1 || !strings.Contains(s[0]["text"].(string), "Hana, Recruiter") || !strings.Contains(s[0]["text"].(string), "Go dev") ||
		!strings.Contains(markup(s[0]), "cr:a:"+id) || strings.Contains(s[0]["text"].(string), "hana_hr") {
		t.Fatalf("request: %v", s)
	}

	// someone else can't answer it
	fake.reset()
	a.bot.handle(ctx, callback(hrTG, "cr:a:"+id))
	if status(id) != contactPending {
		t.Fatal("only the recipient answers")
	}

	// "Not interested": declined, the sender hears nothing
	fake.reset()
	a.bot.handle(ctx, callback(candTG, "cr:d:"+id))
	if s := fake.byMethod("editMessageText"); status(id) != contactDeclined || len(s) != 1 || s[0]["text"] != botEN.contactDeclined || len(fake.sent()) != 0 {
		t.Fatalf("decline: %v", s)
	}

	// "Reply": contacts open both ways, the sender gets a button to the chat
	id = request()
	fake.reset()
	a.bot.handle(ctx, callback(candTG, "cr:a:"+id))
	deadline := time.Now().Add(2 * time.Second)
	for len(fake.sent()) == 0 && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	edits, sent := fake.byMethod("editMessageText"), fake.sent()
	if status(id) != contactAccepted || len(edits) != 1 || !strings.Contains(markup(edits[0]), "https://t.me/hana_hr") ||
		len(sent) != 1 || !strings.Contains(markup(sent[0]), "https://t.me/cody_dev") {
		t.Fatalf("accept: %v %v", edits, sent)
	}
	if open := a.openContacts(ctx, hr, []string{cand}); deref(open[cand]) != "cody_dev" {
		t.Fatalf("open for the sender: %v", open)
	}
	if open := a.openContacts(ctx, cand, []string{hr}); deref(open[hr]) != "hana_hr" {
		t.Fatalf("open for the recipient: %v", open)
	}
}
