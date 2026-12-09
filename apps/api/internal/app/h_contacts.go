package app

import (
	"context"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/tg"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// Contacts. Nobody's Telegram username is shown to anybody by default. Two
// people see each other's once a contact request between them is accepted:
//
//   - a recruiter asks a candidate (optionally about a vacancy, with a short
//     message); the bot shows the candidate the request with "Reply" and
//     "Not interested";
//   - a candidate's application is their request: when the vacancy's owner
//     writes to an applicant, contacts open at once and the applicant is told.
//
// Declining is silent: the sender keeps seeing "sent".

const (
	contactPending  = "pending"
	contactAccepted = "accepted"
	contactDeclined = "declined"

	contactMessageMax = 500
)

// openContacts returns the usernames the viewer may see among ids: the people
// with an accepted request in either direction.
func (a *App) openContacts(ctx context.Context, viewer string, ids []string) map[string]*string {
	out := map[string]*string{}
	if viewer == "" || len(ids) == 0 {
		return out
	}
	rows, err := a.db.Query(ctx, `SELECT u."id", u."tgUsername" FROM "ContactRequest" c
		JOIN "User" u ON u."id" = CASE WHEN c."fromId" = $1 THEN c."toId" ELSE c."fromId" END
		WHERE c."status" = 'accepted' AND (c."fromId" = $1 OR c."toId" = $1) AND u."id" = ANY($2)`, viewer, ids)
	if err != nil {
		slog.Error("open contacts lookup failed", "err", err)
		return out
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var name *string
		if err := rows.Scan(&id, &name); err == nil {
			out[id] = name
		}
	}
	return out
}

// contactRef is where the viewer stands with one person.
func (a *App) contactRef(ctx context.Context, viewer, other string) types.ContactRef {
	var id, from, status string
	err := a.db.QueryRow(ctx, `SELECT "id", "fromId", "status" FROM "ContactRequest"
		WHERE ("fromId" = $1 AND "toId" = $2) OR ("fromId" = $2 AND "toId" = $1)
		ORDER BY ("status" = 'accepted') DESC, "createdAt" DESC LIMIT 1`, viewer, other).Scan(&id, &from, &status)
	if err != nil {
		return types.ContactRef{Status: types.ContactNone}
	}
	return types.ContactRef{Status: contactStatusFor(viewer, from, status), RequestID: &id}
}

// contactStatusFor turns a stored status into what one side is shown.
func contactStatusFor(viewer, from, status string) string {
	switch {
	case status == contactAccepted:
		return types.ContactOpen
	case from == viewer:
		return types.ContactSent // pending or declined: the sender isn't told which
	case status == contactDeclined:
		return "declined"
	}
	return types.ContactIncoming
}

// POST /api/contacts { userId, vacancyId?, message? } — ask to open contacts
func (a *App) handleCreateContact(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	me := userID(r)
	var body struct {
		UserID    string `json:"userId"`
		VacancyID string `json:"vacancyId"`
		Message   string `json:"message"`
	}
	if !readJSON(r, &body) || body.UserID == "" || body.UserID == me {
		fail(w, http.StatusBadRequest, "userId is required")
		return
	}
	message := strings.TrimSpace(body.Message)
	if len([]rune(message)) > contactMessageMax {
		message = string([]rune(message)[:contactMessageMax])
	}
	sender, err := findUser(ctx, a.db, me)
	if err != nil {
		panic(err)
	}
	target, err := findUser(ctx, a.db, body.UserID)
	if err != nil {
		panic(err)
	}
	if sender == nil || target == nil || target.HiddenAt != nil {
		fail(w, http.StatusNotFound, "User not found")
		return
	}
	// Both sides need a username: it is the only way the chat opens afterwards
	if sender.TgUsername == nil || target.TgUsername == nil {
		writeJSON(w, http.StatusConflict, types.Response{Success: false, Error: "A Telegram username is needed on both sides", Code: "no_username"})
		return
	}

	// The vacancy has to be the sender's own; anything else is dropped
	var vacancyID, vacancyTitle *string
	if body.VacancyID != "" {
		var title string
		if err := a.db.QueryRow(ctx, `SELECT "title" FROM "Vacancy" WHERE "id" = $1 AND "userId" = $2`, body.VacancyID, me).Scan(&title); err == nil {
			vacancyID, vacancyTitle = &body.VacancyID, &title
		}
	}

	ref := a.contactRef(ctx, me, target.ID)
	switch ref.Status {
	case types.ContactOpen:
		ok(w, types.ContactResult{Status: types.ContactOpen, RequestID: *ref.RequestID, TgUsername: target.TgUsername})
		return
	case types.ContactSent:
		ok(w, types.ContactResult{Status: types.ContactSent, RequestID: *ref.RequestID})
		return
	case types.ContactIncoming, "declined":
		// They asked first: writing back is the answer
		if err := a.acceptContact(ctx, *ref.RequestID, me, a.quietIfTest(ctx, r)); err != nil {
			panic(err)
		}
		ok(w, types.ContactResult{Status: types.ContactOpen, RequestID: *ref.RequestID, TgUsername: target.TgUsername})
		return
	}

	// Someone who applied to the sender's vacancy has already asked: contacts open at once
	var appliedTo *string
	var appliedTitle string
	err = a.db.QueryRow(ctx, `SELECT v."id", v."title" FROM "VacancyApplication" va JOIN "Vacancy" v ON v."id" = va."vacancyId"
		WHERE va."userId" = $1 AND v."userId" = $2 ORDER BY (v."id" = $3) DESC, va."createdAt" DESC LIMIT 1`,
		target.ID, me, deref(vacancyID)).Scan(&appliedTo, &appliedTitle)
	if err != nil && !isNoRows(err) {
		panic(err)
	}
	status := contactPending
	if appliedTo != nil {
		status, vacancyID, vacancyTitle = contactAccepted, appliedTo, &appliedTitle
	} else {
		// Cold requests are capped per day by the plan
		plan := a.userPlan(ctx, me)
		sent, err := a.count(ctx, `SELECT count(*) FROM "ContactRequest" WHERE "fromId" = $1 AND "createdAt" >= $2`, me, utcDay())
		if err != nil {
			panic(err)
		}
		if sent >= types.Limits[plan].ContactRequests {
			planLimit(w, "Daily contact request limit reached for your plan")
			return
		}
	}

	id, at := newID(), now()
	var responded *time.Time
	if status == contactAccepted {
		responded = &at
	}
	if _, err := a.db.Exec(ctx, `INSERT INTO "ContactRequest" ("id", "fromId", "toId", "vacancyId", "message", "status", "createdAt", "updatedAt", "respondedAt")
		VALUES ($1, $2, $3, $4, $5, $6, $7, $7, $8)`, id, me, target.ID, vacancyID, message, status, at, responded); err != nil {
		panic(err)
	}

	notice := contactNotice{id: id, from: sender, to: target, vacancy: deref(vacancyTitle), message: message}
	nctx := a.quietIfTest(context.WithoutCancel(ctx), r)
	if status == contactAccepted {
		go a.notifyContactReply(nctx, notice)
		ok(w, types.ContactResult{Status: types.ContactOpen, RequestID: id, TgUsername: target.TgUsername})
		return
	}
	go a.notifyContactRequest(nctx, notice)
	ok(w, types.ContactResult{Status: types.ContactSent, RequestID: id})
}

// GET /api/contacts — the viewer's requests, incoming first
func (a *App) handleListContacts(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	me := userID(r)
	rows, err := a.db.Query(ctx, `SELECT c."id", c."fromId", c."status", c."message", c."createdAt", v."id", v."title", u."tgUsername", `+summaryColumns+`
		FROM "ContactRequest" c
		JOIN "User" u ON u."id" = CASE WHEN c."fromId" = $1 THEN c."toId" ELSE c."fromId" END
		LEFT JOIN "Vacancy" v ON v."id" = c."vacancyId"
		WHERE (c."fromId" = $1 OR c."toId" = $1) AND u."hiddenAt" IS NULL
		ORDER BY (c."toId" = $1 AND c."status" = 'pending') DESC, c."createdAt" DESC LIMIT 200`, me)
	if err != nil {
		panic(err)
	}
	defer rows.Close()
	out := []types.ContactRequest{}
	for rows.Next() {
		var c types.ContactRequest
		var from, status string
		var at time.Time
		var vacancyID, vacancyTitle, username *string
		var s summaryRow
		if err := rows.Scan(append([]any{&c.ID, &from, &status, &c.Message, &at, &vacancyID, &vacancyTitle, &username}, s.scanTargets()...)...); err != nil {
			panic(err)
		}
		c.Direction = "in"
		if from == me {
			c.Direction = "out"
		}
		c.Status = contactStatusFor(me, from, status)
		c.CreatedAt = types.ISO(at)
		if vacancyID != nil {
			c.Vacancy = &types.ContactVacancy{ID: *vacancyID, Title: deref(vacancyTitle)}
		}
		c.User = toSummary(&s)
		if c.Status == types.ContactOpen {
			c.User.TgUsername = username
		}
		out = append(out, c)
	}
	ok(w, out)
}

// POST /api/contacts/:id/accept and /decline — the recipient's answer
func (a *App) handleAnswerContact(accept bool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx := r.Context()
		me, id := userID(r), r.PathValue("id")
		if !accept {
			tag, err := a.db.Exec(ctx, `UPDATE "ContactRequest" SET "status" = 'declined', "updatedAt" = $3, "respondedAt" = $3
				WHERE "id" = $1 AND "toId" = $2 AND "status" = 'pending'`, id, me, now())
			if err != nil {
				panic(err)
			}
			if tag.RowsAffected() == 0 {
				fail(w, http.StatusNotFound, "Request not found")
				return
			}
			ok(w, types.ContactResult{Status: "declined", RequestID: id})
			return
		}
		err := a.acceptContact(ctx, id, me, a.quietIfTest(context.WithoutCancel(ctx), r))
		if isNoRows(err) {
			fail(w, http.StatusNotFound, "Request not found")
			return
		}
		if err != nil {
			panic(err)
		}
		var username *string
		_ = a.db.QueryRow(ctx, `SELECT u."tgUsername" FROM "ContactRequest" c JOIN "User" u ON u."id" = c."fromId" WHERE c."id" = $1`, id).Scan(&username)
		ok(w, types.ContactResult{Status: types.ContactOpen, RequestID: id, TgUsername: username})
	}
}

// acceptContact opens contacts on a request addressed to `recipient` (pending,
// or declined earlier and reconsidered) and tells the sender. pgx.ErrNoRows
// when there is no such request.
func (a *App) acceptContact(ctx context.Context, id, recipient string, notifyCtx context.Context) error {
	var from string
	var vacancyTitle *string
	err := a.db.QueryRow(ctx, `UPDATE "ContactRequest" c SET "status" = 'accepted', "updatedAt" = $3, "respondedAt" = $3
		WHERE c."id" = $1 AND c."toId" = $2 AND c."status" IN ('pending', 'declined')
		RETURNING c."fromId", (SELECT v."title" FROM "Vacancy" v WHERE v."id" = c."vacancyId")`, id, recipient, now()).Scan(&from, &vacancyTitle)
	if err != nil {
		return err
	}
	sender, err := findUser(ctx, a.db, from)
	if err != nil || sender == nil {
		return err
	}
	to, err := findUser(ctx, a.db, recipient)
	if err != nil || to == nil {
		return err
	}
	go a.notifyContactAccepted(context.WithoutCancel(notifyCtx), contactNotice{id: id, from: sender, to: to, vacancy: deref(vacancyTitle)})
	return nil
}

var _ = pgx.ErrNoRows

// ── bot side ────────────────────────────────────────────────────────────────

type contactNotice struct {
	id       string
	from, to *userRow
	vacancy  string
	message  string
}

func displayName(u *userRow) string {
	if u.Name != nil && *u.Name != "" {
		return *u.Name
	}
	return u.TgFirstName
}

// chatButton is a button that opens the Telegram chat with a person.
func chatButton(text string, u *userRow) []tg.InlineKeyboardButton {
	return []tg.InlineKeyboardButton{{Text: text, URL: "https://t.me/" + deref(u.TgUsername)}}
}

func (a *App) sendNotice(ctx context.Context, to *userRow, text string, keyboard *tg.InlineKeyboardMarkup) {
	if a.bot == nil || ctx.Value(quietKey{}) != nil {
		return
	}
	if err := a.bot.api.SendMessage(ctx, to.TelegramID, text, tg.SendOptions{DisableLinkPreview: true, ReplyMarkup: keyboard}); err != nil && !tg.IsAPIError(err, 403, 400) {
		slog.Error("bot: contact notice failed", "err", err)
	}
}

// notifyContactRequest shows the recipient who asks, about what, and the two answers.
func (a *App) notifyContactRequest(ctx context.Context, n contactNotice) {
	language := lang(n.to.Language)
	m := messagesFor(language)
	keyboard := &tg.InlineKeyboardMarkup{InlineKeyboard: [][]tg.InlineKeyboardButton{{
		{Text: m.contactAccept, CallbackData: "cr:a:" + n.id},
		{Text: m.contactDecline, CallbackData: "cr:d:" + n.id},
	}}}
	if profile := a.openAppKeyboard(language, appButton{label: "openProfile", path: "/user/" + n.from.ID}); profile != nil {
		keyboard.InlineKeyboard = append(keyboard.InlineKeyboard, profile.InlineKeyboard...)
	}
	a.sendNotice(ctx, n.to, m.contactRequest(displayName(n.from), n.from.Title, n.vacancy, n.message), keyboard)
}

// notifyContactReply tells an applicant that the vacancy's owner is ready to talk.
func (a *App) notifyContactReply(ctx context.Context, n contactNotice) {
	m := messagesFor(lang(n.to.Language))
	a.sendNotice(ctx, n.to, m.contactReply(displayName(n.from), n.vacancy, n.message),
		&tg.InlineKeyboardMarkup{InlineKeyboard: [][]tg.InlineKeyboardButton{chatButton(m.contactWrite(displayName(n.from)), n.from)}})
}

// notifyContactAccepted tells the sender that the other side opened contacts.
func (a *App) notifyContactAccepted(ctx context.Context, n contactNotice) {
	m := messagesFor(lang(n.from.Language))
	a.sendNotice(ctx, n.from, m.contactAccepted(displayName(n.to), n.vacancy),
		&tg.InlineKeyboardMarkup{InlineKeyboard: [][]tg.InlineKeyboardButton{chatButton(m.contactWrite(displayName(n.to)), n.to)}})
}

// onContactDecision is "Reply" / "Not interested" under a request in the bot chat.
func (b *Bot) onContactDecision(ctx context.Context, q *tg.CallbackQuery, accept bool, id string) error {
	if err := b.api.AnswerCallbackQuery(ctx, q.ID, ""); err != nil {
		slog.Debug("bot: answer callback", "err", err)
	}
	user, err := findUserByTelegram(ctx, b.app.db, q.From.ID)
	if err != nil || user == nil || q.Message == nil {
		return err
	}
	m := messagesFor(lang(user.Language))
	edit := func(text string, keyboard *tg.InlineKeyboardMarkup) error {
		return b.api.EditMessage(ctx, q.Message.Chat.ID, q.Message.MessageID, text, keyboard)
	}
	if !accept {
		if _, err := b.app.db.Exec(ctx, `UPDATE "ContactRequest" SET "status" = 'declined', "updatedAt" = $3, "respondedAt" = $3
			WHERE "id" = $1 AND "toId" = $2 AND "status" = 'pending'`, id, user.ID, now()); err != nil {
			return err
		}
		return edit(m.contactDeclined, nil)
	}
	err = b.app.acceptContact(ctx, id, user.ID, ctx)
	if err != nil && !isNoRows(err) {
		return err
	}
	// Already accepted (a second tap) reads the same as accepting now
	var from string
	if err := b.app.db.QueryRow(ctx, `SELECT "fromId" FROM "ContactRequest" WHERE "id" = $1 AND "toId" = $2 AND "status" = 'accepted'`, id, user.ID).Scan(&from); err != nil {
		return edit(m.contactGone, nil)
	}
	sender, err := findUser(ctx, b.app.db, from)
	if err != nil || sender == nil {
		return edit(m.contactGone, nil)
	}
	return edit(m.contactOpened(displayName(sender)), &tg.InlineKeyboardMarkup{InlineKeyboard: [][]tg.InlineKeyboardButton{chatButton(m.contactWrite(displayName(sender)), sender)}})
}
