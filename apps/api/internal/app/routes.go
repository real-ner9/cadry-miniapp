package app

import (
	"net/http"
	"time"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

func (a *App) routes(mux *http.ServeMux) {
	devLimit := func(prod int) int {
		// In dev the browser and the test suites hammer these from localhost
		if a.cfg.AllowUnsignedInitData {
			return 10_000
		}
		return prod
	}
	byUser := func(r *http.Request) string {
		if id := userID(r); id != "" {
			return id
		}
		return "anon"
	}
	minute := time.Minute

	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/" && r.Method == http.MethodGet {
			ok(w, map[string]string{"message": "Cadry Mini App API"})
			return
		}
		fail(w, http.StatusNotFound, "Not found")
	})
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		ok(w, map[string]string{"status": "ok", "timestamp": types.ISO(time.Now())})
	})

	// What the public landing page needs before anyone signs in
	mux.HandleFunc("GET /api/public/config", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "public, max-age=300")
		ok(w, map[string]*string{"botUrl": a.botURL()})
	})

	// Sign-in: Telegram initData in the mini app, the bot for the web workspace.
	// The per-IP limit has to survive carrier-grade NAT: many Telegram users share an IP.
	mux.HandleFunc("POST /api/auth/telegram", a.newLimiter(minute, devLimit(120), nil).wrap(a.handleTelegramAuth))
	mux.HandleFunc("GET /api/auth/me", a.auth(a.handleMe))
	mux.HandleFunc("POST /api/auth/web/start", a.newLimiter(minute, devLimit(20), nil).wrap(a.handleWebLoginStart))
	mux.HandleFunc("GET /api/auth/web/{id}", a.handleWebLoginPoll)

	// One bot DM per user per 10 s is plenty, keyed by user, not IP
	mux.HandleFunc("POST /api/onboarding/request-video-note", a.auth(a.newLimiter(minute, 6, byUser).wrap(a.handleRequestVideoNote)))
	mux.HandleFunc("POST /api/onboarding/complete", a.auth(a.handleOnboardingComplete))
	mux.HandleFunc("POST /api/onboarding/dev-verify", a.auth(a.handleDevVerify))
	mux.HandleFunc("POST /api/onboarding/dev-reset", a.auth(a.handleDevReset))
	mux.HandleFunc("POST /api/onboarding/dev-snapshot", a.auth(a.handleDevSnapshot))
	mux.HandleFunc("POST /api/onboarding/dev-restore", a.auth(a.handleDevRestore))

	mux.HandleFunc("POST /api/telegram/webhook", a.handleWebhook)

	mux.HandleFunc("GET /api/users/{id}", a.handleGetUser)
	mux.HandleFunc("GET /api/me/profile", a.auth(a.handleGetProfile))
	mux.HandleFunc("PUT /api/me/profile", a.auth(a.handleUpdateProfile))
	mux.HandleFunc("PUT /api/me/profile/skills", a.auth(a.handleUpdateSkills))
	mux.HandleFunc("GET /api/me/views", a.auth(a.handleProfileViews))
	mux.HandleFunc("POST /api/me/consent", a.auth(a.handleConsent))
	mux.HandleFunc("DELETE /api/me", a.auth(a.handleDeleteAccount))

	uploadLimit := a.newLimiter(minute, 20, nil)
	mux.HandleFunc("POST /api/upload", a.auth(uploadLimit.wrap(a.handleUploadImage)))
	mux.HandleFunc("POST /api/upload/resume", a.auth(uploadLimit.wrap(a.handleUploadResume)))
	mux.HandleFunc("POST /api/upload/vacancy-text", a.auth(uploadLimit.wrap(a.handleVacancyText)))
	mux.HandleFunc("GET /api/media/{key...}", a.handleMedia)

	mux.HandleFunc("POST /api/search", a.handleSearch)
	mux.HandleFunc("GET /api/search/people", a.handleSearchPeople)
	mux.HandleFunc("GET /api/search/vacancies", a.handleSearchVacancies)
	mux.HandleFunc("GET /api/geo/cities", a.handleCities)

	mux.HandleFunc("GET /api/vacancies", a.handleListVacancies)
	mux.HandleFunc("POST /api/vacancies", a.auth(a.handleCreateVacancy))
	mux.HandleFunc("GET /api/vacancies/matching", a.auth(a.handleMatchingVacancies))
	mux.HandleFunc("GET /api/vacancies/{id}", a.handleGetVacancy)
	mux.HandleFunc("PATCH /api/vacancies/{id}", a.auth(a.handleUpdateVacancy))
	mux.HandleFunc("DELETE /api/vacancies/{id}", a.auth(a.handleDeleteVacancy))
	mux.HandleFunc("POST /api/vacancies/{id}/apply", a.auth(a.handleApply))
	mux.HandleFunc("POST /api/vacancies/{id}/interview/remind", a.auth(a.handleInterviewRemind))
	mux.HandleFunc("POST /api/vacancies/{id}/dev-answers", a.auth(a.handleDevAnswers))
	mux.HandleFunc("GET /api/vacancies/{id}/applicants", a.auth(a.handleApplicants))
	mux.HandleFunc("GET /api/vacancies/{id}/applied", a.auth(a.handleApplied))

	mux.HandleFunc("GET /api/contacts", a.auth(a.handleListContacts))
	mux.HandleFunc("POST /api/contacts", a.auth(a.newLimiter(minute, devLimit(20), byUser).wrap(a.handleCreateContact)))
	mux.HandleFunc("POST /api/contacts/{id}/accept", a.auth(a.handleAnswerContact(true)))
	mux.HandleFunc("POST /api/contacts/{id}/decline", a.auth(a.handleAnswerContact(false)))
	mux.HandleFunc("GET /api/shortlist", a.auth(a.handleListShortlist))
	mux.HandleFunc("PUT /api/shortlist/{userId}", a.auth(a.handleUpsertShortlist))
	mux.HandleFunc("DELETE /api/shortlist/{userId}", a.auth(a.handleDeleteShortlist))

	mux.HandleFunc("GET /api/billing", a.auth(a.handleBilling))
	mux.HandleFunc("POST /api/billing/invoice", a.auth(a.handleInvoice))
	mux.HandleFunc("POST /api/billing/dev-activate", a.auth(a.handleDevActivate))
	mux.HandleFunc("POST /api/admin/plan", a.auth(a.handleAdminPlan))

	mux.HandleFunc("POST /api/ai/analysis", a.auth(a.handleAnalysis))
	mux.HandleFunc("POST /api/ai/compare", a.auth(a.handleCompare))
	mux.HandleFunc("POST /api/ai/vacancy-draft", a.auth(a.handleVacancyDraft))
	mux.HandleFunc("POST /api/ai/vacancy-chat", a.auth(a.newLimiter(minute, devLimit(20), byUser).wrap(a.handleVacancyChat)))
	mux.HandleFunc("POST /api/ai/profile-review", a.auth(a.handleProfileReview))
	mux.HandleFunc("POST /api/ai/resume-profile", a.auth(a.handleResumeProfile))

	mux.HandleFunc("GET /api/saved-searches", a.auth(a.handleListSavedSearches))
	mux.HandleFunc("POST /api/saved-searches", a.auth(a.handleCreateSavedSearch))
	mux.HandleFunc("DELETE /api/saved-searches/{id}", a.auth(a.handleDeleteSavedSearch))
	mux.HandleFunc("POST /api/saved-searches/dev-run", a.auth(a.handleDevRunSavedSearches))

	mux.HandleFunc("POST /api/reports", a.auth(a.newLimiter(time.Hour, 20, nil).wrap(a.handleReport)))
}

// devOnly answers 404 outside dev; true when the caller should stop.
func (a *App) devOnly(w http.ResponseWriter) bool {
	if !a.cfg.AllowUnsignedInitData {
		fail(w, http.StatusNotFound, "Not found")
		return true
	}
	return false
}

// botURL is the bot chat link, nil without a configured username.
func (a *App) botURL() *string {
	if a.cfg.BotUsername == "" {
		return nil
	}
	return strp("https://t.me/" + a.cfg.BotUsername)
}
