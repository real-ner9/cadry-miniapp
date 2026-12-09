package app

import (
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/ai"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// Posting a vacancy by talking: the page keeps the dialog, the server answers
// one turn at a time. A dialog costs one "vacancy draft" of the day however
// many corrections follow, so the server remembers which dialogs it has
// already charged for (in memory: after a restart the next turn is charged
// again, which is the worst that happens).

const (
	chatTurnsMax    = 16        // turns one charge covers
	chatSessionTTL  = time.Hour // a dialog left alone this long starts over
	chatMessagesMax = 30
	chatMessageMax  = 6000 // a pasted job description fits
)

type chatSession struct {
	id    string
	turns int
	at    time.Time
}

// vacancyChats: user id → the dialog they have paid for.
var vacancyChats sync.Map

// POST /api/ai/vacancy-chat { messages: [{role, content}], draft?, session? } → { reply, draft, session }
func (a *App) handleVacancyChat(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	me := userID(r)
	plan, language := a.aiViewer(ctx, me)
	if !a.aiEnabled(r) {
		a.aiUnavailable(w)
		return
	}
	var body struct {
		Messages []struct {
			Role    string `json:"role"`
			Content string `json:"content"`
		} `json:"messages"`
		Draft   *types.VacancyDraft `json:"draft"`
		Session string              `json:"session"`
	}
	if !readJSON(r, &body) || len(body.Messages) == 0 {
		fail(w, http.StatusBadRequest, "messages are required")
		return
	}
	if len(body.Messages) > chatMessagesMax {
		body.Messages = body.Messages[len(body.Messages)-chatMessagesMax:]
	}
	history := make([]ai.ChatMessage, 0, len(body.Messages))
	for _, m := range body.Messages {
		role := "user"
		if m.Role == "assistant" {
			role = "assistant"
		}
		if text := strings.TrimSpace(m.Content); text != "" {
			history = append(history, ai.ChatMessage{Role: role, Content: prefix(text, chatMessageMax)})
		}
	}
	if len(history) == 0 || history[len(history)-1].Role != "user" {
		fail(w, http.StatusBadRequest, "The last message has to be the recruiter's")
		return
	}

	// A known dialog with turns left goes on for free; anything else is a new one and is charged
	var session *chatSession
	if v, found := vacancyChats.Load(me); found {
		if s := v.(*chatSession); s.id == body.Session && s.turns < chatTurnsMax && time.Since(s.at) < chatSessionTTL {
			session = s
		}
	}
	charged := false
	if session == nil {
		allowed, err := a.consumeAiUsage(ctx, me, types.UsageVacancyDraft, plan)
		if err != nil {
			panic(err)
		}
		if !allowed {
			planLimit(w, "Daily AI limit reached for your plan")
			return
		}
		charged = true
		session = &chatSession{id: newID()}
	}

	turn, err := a.ai.VacancyChat(ctx, history, body.Draft, ai.Opts{Plan: plan, Language: language})
	if err != nil || turn == nil {
		if err != nil {
			slog.Error("ai feature failed", "kind", "vacancyChat", "err", err)
		}
		if charged {
			a.refundAiUsage(ctx, me, types.UsageVacancyDraft)
		}
		fail(w, http.StatusBadGateway, "AI could not answer, please try again")
		return
	}
	session.turns++
	session.at = time.Now()
	vacancyChats.Store(me, session)
	ok(w, types.VacancyChatTurn{Reply: turn.Reply, Draft: turn.Draft, Session: session.id})
}
