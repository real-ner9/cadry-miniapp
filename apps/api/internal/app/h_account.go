package app

import (
	"context"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/initdata"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/storage"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// webLoginTTL: a web sign-in link is good for this long; the bot refuses older ones.
const webLoginTTL = 10 * time.Minute

// POST /api/auth/telegram — exchange Telegram initData for a JWT
func (a *App) handleTelegramAuth(w http.ResponseWriter, r *http.Request) {
	body, _ := readObject(r)
	raw, _ := strField(body, "initData")
	if raw == "" {
		fail(w, http.StatusBadRequest, "initData is required")
		return
	}
	verified := a.cfg.BotToken != "" && initdata.Verify(raw, a.cfg.BotToken, initdata.DefaultMaxAge)
	if !verified && !a.cfg.AllowUnsignedInitData {
		fail(w, http.StatusUnauthorized, "Invalid Telegram init data")
		return
	}
	parsed := initdata.Parse(raw)
	if parsed == nil || parsed.User == nil {
		fail(w, http.StatusBadRequest, "initData has no user")
		return
	}
	tu := parsed.User
	p := tgProfile{ID: tu.ID, FirstName: tu.FirstName, LastName: tu.LastName, Username: tu.Username, PhotoURL: tu.PhotoURL}
	if tu.LanguageCode != nil {
		p.LanguageCode = *tu.LanguageCode
	}
	user, err := a.upsertTelegramUser(r.Context(), p)
	if err != nil {
		panic(err)
	}
	if user.Onboarded && a.aiEnabled(r) {
		go a.warmMatchingVacancies(user.ID)
	}
	ok(w, types.AuthResponse{Token: a.signToken(user.ID), User: toUser(user, userOpts{private: true})})
}

// GET /api/auth/me
func (a *App) handleMe(w http.ResponseWriter, r *http.Request) { a.handleGetProfile(w, r) }

// POST /api/auth/web/start — a one-time login link into the bot for the web workspace
func (a *App) handleWebLoginStart(w http.ResponseWriter, r *http.Request) {
	if a.cfg.BotUsername == "" {
		fail(w, http.StatusServiceUnavailable, "bot_unavailable")
		return
	}
	// 24 random bytes: unguessable, and fits Telegram's 64-character start parameter
	id := randomURLToken(24)
	ctx := r.Context()
	t := now()
	if _, err := a.db.Exec(ctx, `INSERT INTO "WebLogin" ("id", "createdAt") VALUES ($1, $2)`, id, t); err != nil {
		panic(err)
	}
	// Old links are useless after the TTL; drop them while we're here
	if _, err := a.db.Exec(ctx, `DELETE FROM "WebLogin" WHERE "createdAt" < $1`, t.Add(-webLoginTTL)); err != nil {
		slog.Error("web login cleanup", "err", err)
	}
	ok(w, map[string]string{"loginId": id, "botUrl": "https://t.me/" + a.cfg.BotUsername + "?start=login_" + id})
}

// GET /api/auth/web/:id — poll: pending until confirmed in the bot, then the session (once)
func (a *App) handleWebLoginPoll(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := r.PathValue("id")
	var created time.Time
	var uid *string
	err := a.db.QueryRow(ctx, `SELECT "createdAt", "userId" FROM "WebLogin" WHERE "id" = $1`, id).Scan(&created, &uid)
	if isNoRows(err) || (err == nil && created.Before(time.Now().Add(-webLoginTTL))) {
		fail(w, http.StatusNotFound, "login_expired")
		return
	}
	if err != nil {
		panic(err)
	}
	if uid == nil {
		ok(w, map[string]string{"status": "pending"})
		return
	}
	// One exchange per link: a copied link can't be replayed for a second session
	tag, err := a.db.Exec(ctx, `DELETE FROM "WebLogin" WHERE "id" = $1`, id)
	if err != nil {
		panic(err)
	}
	var user *userRow
	if tag.RowsAffected() > 0 {
		if user, err = findUser(ctx, a.db, *uid); err != nil {
			panic(err)
		}
	}
	if user == nil {
		fail(w, http.StatusNotFound, "login_expired")
		return
	}
	ok(w, struct {
		Status string     `json:"status"`
		Token  string     `json:"token"`
		User   types.User `json:"user"`
	}{"confirmed", a.signToken(user.ID), toUser(user, userOpts{private: true})})
}

// POST /api/onboarding/request-video-note — the bot DMs the user instructions
func (a *App) handleRequestVideoNote(w http.ResponseWriter, r *http.Request) {
	user, err := findUser(r.Context(), a.db, userID(r))
	if err != nil {
		panic(err)
	}
	if user == nil {
		fail(w, http.StatusNotFound, "User not found")
		return
	}
	if a.bot == nil {
		fail(w, http.StatusServiceUnavailable, "bot_unavailable")
		return
	}
	if err := a.sendVideoNoteRequest(r.Context(), user.TelegramID, user.Language); err != nil {
		// Typically 403: the user never started the bot, so it can't DM them
		slog.Error("sendVideoNoteRequest failed", "err", err)
	}
	ok(w, map[string]*string{"botUrl": a.botURL()})
}

// POST /api/onboarding/complete — save the mini form and mark onboarded
func (a *App) handleOnboardingComplete(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, err := findUser(ctx, a.db, userID(r))
	if err != nil {
		panic(err)
	}
	if user == nil {
		fail(w, http.StatusNotFound, "User not found")
		return
	}
	if user.VerifiedAt == nil {
		fail(w, http.StatusBadRequest, "video_note_required")
		return
	}
	body, _ := readObject(r)
	fields := pickProfileFields(body)
	name := deref(user.Name)
	if fields.name != nil {
		name = *fields.name
	}
	title := user.Title
	if fields.title != nil {
		title = *fields.title
	}
	if strings.TrimSpace(name) == "" || strings.TrimSpace(title) == "" {
		fail(w, http.StatusBadRequest, "profile_incomplete")
		return
	}
	fields.name, fields.title = &name, &title
	s := &setter{}
	fields.apply(s)
	s.set("onboarded", true)
	updated, err := updateUser(ctx, a.db, user.ID, s)
	if err != nil {
		panic(err)
	}
	ok(w, toUser(updated, userOpts{private: true}))
}

// Dev-only shortcuts (ALLOW_UNSIGNED_INIT_DATA=true) let the browser and e2e
// tests walk the whole flow without Telegram. The sample media is uploaded by
// `go run ./cmd/seeddevmedia`.
var (
	sampleVideo = storage.MediaURL("samples/dev-video-note.mp4")
	sampleThumb = storage.MediaURL("samples/dev-video-note.jpg")
)

// POST /api/onboarding/dev-verify — pretend the bot received a video note
func (a *App) handleDevVerify(w http.ResponseWriter, r *http.Request) {
	if a.devOnly(w) {
		return
	}
	s := &setter{}
	s.set("verifiedAt", now())
	s.set("videoNoteUrl", sampleVideo)
	s.set("videoNoteThumbUrl", sampleThumb)
	s.set("videoNoteDuration", 6)
	a.respondUpdatedUser(w, r, s)
}

// POST /api/onboarding/dev-reset — back to a brand-new free account (keeps vacancies and shortlist)
func (a *App) handleDevReset(w http.ResponseWriter, r *http.Request) {
	if a.devOnly(w) {
		return
	}
	s := &setter{}
	s.set("onboarded", false)
	for _, col := range []string{"verifiedAt", "videoNoteUrl", "videoNoteThumbUrl", "videoNoteDuration", "resumeUrl", "resumeText", "planUntil", "consentAt", "consentVersion"} {
		s.set(col, nil)
	}
	s.set("plan", "free")
	ctx := r.Context()
	updated, err := updateUser(ctx, a.db, userID(r), s)
	if err != nil {
		panic(err)
	}
	if updated == nil {
		fail(w, http.StatusInternalServerError, "Internal server error")
		return
	}
	a.db.Exec(ctx, `DELETE FROM "AiUsage" WHERE "userId" = $1`, updated.ID)
	a.db.Exec(ctx, `DELETE FROM "SavedSearch" WHERE "userId" = $1`, updated.ID)
	a.db.Exec(ctx, `DELETE FROM "ContactRequest" WHERE "fromId" = $1 OR "toId" = $1`, updated.ID)
	ok(w, toUser(updated, userOpts{private: true}))
}

func (a *App) respondUpdatedUser(w http.ResponseWriter, r *http.Request, s *setter) {
	updated, err := updateUser(r.Context(), a.db, userID(r), s)
	if err != nil {
		panic(err)
	}
	if updated == nil {
		// Prisma's update throws for a missing row; the Node API answered 500
		fail(w, http.StatusInternalServerError, "Internal server error")
		return
	}
	ok(w, toUser(updated, userOpts{private: true}))
}

// POST /api/telegram/webhook — Telegram → bot updates (webhook mode only)
func (a *App) handleWebhook(w http.ResponseWriter, r *http.Request) {
	if a.bot == nil || a.cfg.BotMode != "webhook" {
		fail(w, http.StatusNotFound, "Not found")
		return
	}
	a.bot.webhook(w, r)
}

// GET /api/users/:id — public profile (+ the viewer's shortlist stage when signed in)
func (a *App) handleGetUser(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := r.PathValue("id")
	row, err := findUser(ctx, a.db, id)
	if err != nil {
		panic(err)
	}
	viewer := a.optionalUserID(r)
	isOwn := viewer == id
	// Hidden by moderation: gone for everyone but the owner
	if row == nil || (row.HiddenAt != nil && !isOwn) {
		fail(w, http.StatusNotFound, "User not found")
		return
	}
	opts := userOpts{private: isOwn}
	if viewer != "" && !isOwn {
		stages, err := a.shortlistStages(ctx, viewer, []string{id})
		if err != nil {
			panic(err)
		}
		opts.stage, opts.stageSet = stageOf(stages, id), true
		background(r, "profile view record", func(ctx context.Context) error { return a.recordProfileView(ctx, viewer, id) })
	}
	out := toUser(row, opts)
	if viewer != "" && !isOwn {
		// Their username shows only once contacts are open between the two
		ref := a.contactRef(ctx, viewer, id)
		out.Contact = types.Some(ref)
		if ref.Status == types.ContactOpen {
			out.TgUsername = row.TgUsername
		}
	}
	ok(w, out)
}

// GET /api/me/profile
func (a *App) handleGetProfile(w http.ResponseWriter, r *http.Request) {
	user, err := findUser(r.Context(), a.db, userID(r))
	if err != nil {
		panic(err)
	}
	if user == nil {
		fail(w, http.StatusNotFound, "User not found")
		return
	}
	ok(w, toUser(user, userOpts{private: true}))
}

// PUT /api/me/profile — editable fields, plus a manual language override
func (a *App) handleUpdateProfile(w http.ResponseWriter, r *http.Request) {
	body, _ := readObject(r)
	s := &setter{}
	pickProfileFields(body).apply(s)
	if l, _ := strField(body, "language"); l == "ru" || l == "en" {
		s.set("language", l)
		s.set("languageManual", true)
	}
	a.respondUpdatedUser(w, r, s)
}

// PUT /api/me/profile/skills — replace the ordered skills list
func (a *App) handleUpdateSkills(w http.ResponseWriter, r *http.Request) {
	body, _ := readObject(r)
	fields := pickProfileFields(map[string]any{"skills": body["skills"]})
	skills := fields.skills
	if !fields.skillsSet {
		skills = []string{}
	}
	s := &setter{}
	s.set("skills", skills)
	updated, err := updateUser(r.Context(), a.db, userID(r), s)
	if err != nil {
		panic(err)
	}
	if updated == nil {
		fail(w, http.StatusInternalServerError, "Internal server error")
		return
	}
	ok(w, map[string][]string{"skills": updated.Skills})
}

// POST /api/me/consent { version } — accept the current terms and privacy policy
func (a *App) handleConsent(w http.ResponseWriter, r *http.Request) {
	body, _ := readObject(r)
	// Only the version the client actually showed counts as consent
	if v, _ := strField(body, "version"); v != types.LegalVersion {
		fail(w, http.StatusConflict, "outdated_terms")
		return
	}
	s := &setter{}
	s.set("consentAt", now())
	s.set("consentVersion", types.LegalVersion)
	a.respondUpdatedUser(w, r, s)
}

// DELETE /api/me — delete the account with all its data and files
func (a *App) handleDeleteAccount(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := userID(r)
	user, err := findUser(ctx, a.db, id)
	if err != nil {
		panic(err)
	}
	if user == nil {
		fail(w, http.StatusNotFound, "User not found")
		return
	}
	a.cancelSubscriptions(ctx, user.TelegramID, id, "", 5)
	if err := a.deleteAccount(ctx, id); err != nil {
		panic(err)
	}
	a.notifyUser(ctx, user.TelegramID, user.Language, func(m *botStrings) string { return m.accountDeleted }, nil)
	okNull(w)
}

// POST /api/reports { targetType, targetId, reason, comment? } — complain about a profile or vacancy
func (a *App) handleReport(w http.ResponseWriter, r *http.Request) {
	body, valid := readObject(r)
	targetType, _ := strField(body, "targetType")
	targetID, idOK := strField(body, "targetId")
	reason, _ := strField(body, "reason")
	if !valid || (targetType != "user" && targetType != "vacancy") || !idOK || !contains(types.ReportReasons, reason) {
		fail(w, http.StatusBadRequest, "Invalid report")
		return
	}
	var comment *string
	if c, ok := strField(body, "comment"); ok {
		if c = cut(c, 500); c != "" {
			comment = &c
		}
	}
	res, err := a.fileReport(r.Context(), userID(r), targetType, targetID, reason, comment)
	if err != nil {
		panic(err)
	}
	if !res.ok {
		if res.err == "self" {
			fail(w, http.StatusBadRequest, "You can't report yourself")
		} else {
			fail(w, http.StatusNotFound, "Not found")
		}
		return
	}
	// A repeated report from the same person updates it without pinging moderators again
	if res.created {
		notice := reportNotice{targetType: targetType, targetID: targetID, reason: reason, comment: comment, openReports: res.openReports, autoHidden: res.autoHidden}
		background(r, "moderator notification", func(ctx context.Context) error { a.notifyModerators(ctx, notice); return nil })
	}
	okNull(w)
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}
