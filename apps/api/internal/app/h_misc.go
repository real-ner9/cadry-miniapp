package app

import (
	"context"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/ai"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// ── shortlist ───────────────────────────────────────────────────────────────

const shortlistEntryColumns = `s."candidateId", s."stage", s."note", s."createdAt", s."updatedAt", ` + summaryColumns

func scanShortlistEntry(row interface{ Scan(...any) error }) (types.ShortlistEntry, error) {
	var e types.ShortlistEntry
	var created, updated time.Time
	var s summaryRow
	if err := row.Scan(append([]any{&e.CandidateID, &e.Stage, &e.Note, &created, &updated}, s.scanTargets()...)...); err != nil {
		return e, err
	}
	e.CreatedAt, e.UpdatedAt = types.ISO(created), types.ISO(updated)
	e.User = toSummary(&s)
	stage := e.Stage
	e.User.Shortlist = stageRef(&stage)
	return e, nil
}

// GET /api/shortlist?stage=new — the viewer's saved candidates
func (a *App) handleListShortlist(w http.ResponseWriter, r *http.Request) {
	args := []any{userID(r)}
	where := `s."ownerId" = $1 AND u."hiddenAt" IS NULL`
	if stage := r.URL.Query().Get("stage"); types.IsShortlistStage(stage) {
		args = append(args, stage)
		where += ` AND s."stage" = $2`
	}
	rows, err := a.db.Query(r.Context(), `SELECT `+shortlistEntryColumns+` FROM "Shortlist" s JOIN "User" u ON u."id" = s."candidateId"
		WHERE `+where+` ORDER BY s."updatedAt" DESC`, args...)
	if err != nil {
		panic(err)
	}
	defer rows.Close()
	out := []types.ShortlistEntry{}
	for rows.Next() {
		e, err := scanShortlistEntry(rows)
		if err != nil {
			panic(err)
		}
		out = append(out, e)
	}
	ids := make([]string, len(out))
	for i := range out {
		ids[i] = out[i].CandidateID
	}
	open := a.openContacts(r.Context(), userID(r), ids)
	for i := range out {
		if name, yes := open[out[i].CandidateID]; yes {
			out[i].User.TgUsername = name
		}
	}
	ok(w, out)
}

// PUT /api/shortlist/:userId — add or update (stage, note)
func (a *App) handleUpsertShortlist(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	owner := userID(r)
	candidateID := r.PathValue("userId")
	if candidateID == owner {
		fail(w, http.StatusBadRequest, "Cannot shortlist yourself")
		return
	}
	body, _ := readObject(r)
	stageValue, stageSent := body["stage"]
	stage, _ := stageValue.(string)
	if stageSent && !types.IsShortlistStage(stage) {
		fail(w, http.StatusBadRequest, "Invalid stage")
		return
	}
	noteValue, noteSent := body["note"]
	var note *string
	noteSet := false
	switch v := noteValue.(type) {
	case nil:
		if noteSent {
			noteSet = true
		}
	case string:
		noteSet = true
		if n := cut(v, 500); n != "" {
			note = &n
		}
	}

	var exists bool
	if err := a.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM "User" WHERE "id" = $1)`, candidateID).Scan(&exists); err != nil {
		panic(err)
	}
	if !exists {
		fail(w, http.StatusNotFound, "User not found")
		return
	}

	// Only adding counts against the cap; moving an entry between stages never does
	if limit := types.Limits[a.userPlan(ctx, owner)].Shortlist; limit != nil {
		var saved bool
		a.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM "Shortlist" WHERE "ownerId" = $1 AND "candidateId" = $2)`, owner, candidateID).Scan(&saved)
		if !saved {
			n, err := a.count(ctx, `SELECT count(*) FROM "Shortlist" WHERE "ownerId" = $1`, owner)
			if err != nil {
				panic(err)
			}
			if n >= *limit {
				planLimit(w, "Shortlist limit reached for your plan")
				return
			}
		}
	}

	createStage := "new"
	if stage != "" {
		createStage = stage
	}
	t := now()
	set := []string{`"updatedAt" = $6`}
	if stage != "" {
		set = append(set, `"stage" = EXCLUDED."stage"`)
	}
	if noteSet {
		set = append(set, `"note" = EXCLUDED."note"`)
	}
	row := a.db.QueryRow(ctx, `WITH up AS (
			INSERT INTO "Shortlist" ("id", "ownerId", "candidateId", "stage", "note", "createdAt", "updatedAt")
			VALUES ($1, $2, $3, $4, $5, $6, $6)
			ON CONFLICT ("ownerId", "candidateId") DO UPDATE SET `+strings.Join(set, ", ")+`
			RETURNING *)
		SELECT `+shortlistEntryColumns+` FROM up s JOIN "User" u ON u."id" = s."candidateId"`,
		newID(), owner, candidateID, createStage, note, t)
	e, err := scanShortlistEntry(row)
	if err != nil {
		panic(err)
	}
	ok(w, e)
}

// DELETE /api/shortlist/:userId
func (a *App) handleDeleteShortlist(w http.ResponseWriter, r *http.Request) {
	if _, err := a.db.Exec(r.Context(), `DELETE FROM "Shortlist" WHERE "ownerId" = $1 AND "candidateId" = $2`, userID(r), r.PathValue("userId")); err != nil {
		panic(err)
	}
	okNull(w)
}

// ── profile views ───────────────────────────────────────────────────────────

// recordProfileView remembers that viewer opened viewed's profile (one row per pair, latest time wins).
func (a *App) recordProfileView(ctx context.Context, viewer, viewed string) error {
	_, err := a.db.Exec(ctx, `INSERT INTO "ProfileView" ("viewerId", "viewedId", "viewedAt") VALUES ($1, $2, $3)
		ON CONFLICT ("viewerId", "viewedId") DO UPDATE SET "viewedAt" = EXCLUDED."viewedAt"`, viewer, viewed, now())
	return err
}

// GET /api/me/views — how many recruiters looked at me; who, on plans with profileViewers
func (a *App) handleProfileViews(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	me := userID(r)
	since := now().Add(-30 * 24 * time.Hour)
	views, err := a.count(ctx, `SELECT count(*) FROM "ProfileView" WHERE "viewedId" = $1 AND "viewedAt" >= $2`, me, since)
	if err != nil {
		panic(err)
	}
	shortlistedBy, err := a.count(ctx, `SELECT count(*) FROM "Shortlist" WHERE "candidateId" = $1`, me)
	if err != nil {
		panic(err)
	}
	out := types.ProfileViewsSummary{Views30d: views, ShortlistedBy: shortlistedBy}
	if types.PlanHas(a.userPlan(ctx, me), types.FeatureProfileViewers) {
		rows, err := a.db.Query(ctx, `SELECT u."id", u."name", NULL::text, u."title", u."thumbnailUrl", p."viewedAt"
			FROM "ProfileView" p JOIN "User" u ON u."id" = p."viewerId"
			WHERE p."viewedId" = $1 AND p."viewedAt" >= $2 ORDER BY p."viewedAt" DESC LIMIT 50`, me, since)
		if err != nil {
			panic(err)
		}
		out.Viewers = []types.ProfileViewer{}
		for rows.Next() {
			var v types.ProfileViewer
			var at time.Time
			if err := rows.Scan(&v.ID, &v.Name, &v.TgUsername, &v.Title, &v.ThumbnailURL, &at); err != nil {
				rows.Close()
				panic(err)
			}
			v.ViewedAt = types.ISO(at)
			out.Viewers = append(out.Viewers, v)
		}
		rows.Close()
	}
	ok(w, out)
}

// ── billing ─────────────────────────────────────────────────────────────────

// GET /api/billing — current plan, today's AI usage and limits
func (a *App) handleBilling(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	me := userID(r)
	var planName string
	var until *time.Time
	var telegramID int64
	err := a.db.QueryRow(ctx, `SELECT "plan", "planUntil", "telegramId" FROM "User" WHERE "id" = $1`, me).Scan(&planName, &until, &telegramID)
	if isNoRows(err) {
		fail(w, http.StatusNotFound, "User not found")
		return
	}
	if err != nil {
		panic(err)
	}
	plan := effectivePlan(planName, until)
	usage, err := a.aiUsageToday(ctx, me)
	if err != nil {
		panic(err)
	}
	var counts types.BillingCounts
	err = a.db.QueryRow(ctx, `SELECT
		(SELECT count(*) FROM "Vacancy" WHERE "userId" = $1),
		(SELECT count(*) FROM "Shortlist" WHERE "ownerId" = $1),
		(SELECT count(*) FROM "SavedSearch" WHERE "userId" = $1)`, me).Scan(&counts.Vacancies, &counts.Shortlist, &counts.SavedSearches)
	if err != nil {
		panic(err)
	}
	status := types.BillingStatus{Plan: plan, Usage: usage, Limits: types.Limits[plan], Counts: counts, PaymentsEnabled: a.bot != nil}
	if plan != types.PlanFree {
		status.PlanUntil = types.ISOPtr(until)
	}
	if a.cfg.IsAdmin(telegramID) {
		status.AdminPriceStars = adminPriceStars
	}
	ok(w, status)
}

// POST /api/billing/invoice { plan } — a Telegram Stars invoice link for invoice.openUrl()
func (a *App) handleInvoice(w http.ResponseWriter, r *http.Request) {
	body, _ := readObject(r)
	plan, _ := strField(body, "plan")
	if !types.IsPaidPlan(plan) {
		fail(w, http.StatusBadRequest, "Unknown plan")
		return
	}
	if a.bot == nil {
		fail(w, http.StatusServiceUnavailable, "Payments are unavailable")
		return
	}
	var language string
	var telegramID int64
	err := a.db.QueryRow(r.Context(), `SELECT "language", "telegramId" FROM "User" WHERE "id" = $1`, userID(r)).Scan(&language, &telegramID)
	if isNoRows(err) {
		fail(w, http.StatusNotFound, "User not found")
		return
	}
	if err != nil {
		panic(err)
	}
	// An admin pays the admin price, unless they ask for the real one (looking at the app as an ordinary user)
	full, _ := body["fullPrice"].(bool)
	url, err := a.createPlanInvoice(r.Context(), userID(r), language, plan, a.cfg.IsAdmin(telegramID) && !full)
	if err != nil {
		panic(err)
	}
	ok(w, map[string]string{"url": url})
}

// POST /api/billing/dev-activate { plan } — switch plans without paying (dev only)
func (a *App) handleDevActivate(w http.ResponseWriter, r *http.Request) {
	if a.devOnly(w) {
		return
	}
	body, _ := readObject(r)
	plan, _ := strField(body, "plan")
	if !types.IsPaidPlan(plan) {
		plan = "free"
	}
	var until *time.Time
	if plan != "free" {
		t := now().Add(planPeriodDays * 24 * time.Hour)
		until = &t
	}
	ctx := r.Context()
	s := &setter{}
	s.set("plan", plan)
	s.set("planUntil", until)
	if _, err := updateUser(ctx, a.db, userID(r), s); err != nil {
		panic(err)
	}
	if _, err := a.db.Exec(ctx, `DELETE FROM "AiUsage" WHERE "userId" = $1`, userID(r)); err != nil {
		panic(err)
	}
	ok(w, map[string]string{"plan": plan})
}

// adminPlanDays: a plan an admin gives themselves runs for a year, long enough not to think about.
const adminPlanDays = 365

// POST /api/admin/plan { plan } — an admin (ADMIN_TELEGRAM_IDS) puts their own account on any plan,
// without paying, to see the service the way each plan sees it. Production too; nobody else may.
func (a *App) handleAdminPlan(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	user, err := findUser(ctx, a.db, userID(r))
	if err != nil {
		panic(err)
	}
	if user == nil || !a.cfg.IsAdmin(user.TelegramID) {
		fail(w, http.StatusForbidden, "Forbidden")
		return
	}
	body, _ := readObject(r)
	plan, _ := strField(body, "plan")
	if plan != "free" && !types.IsPaidPlan(plan) {
		fail(w, http.StatusBadRequest, "Unknown plan")
		return
	}
	var until *time.Time
	if plan != "free" {
		t := now().Add(adminPlanDays * 24 * time.Hour)
		until = &t
	}
	s := &setter{}
	s.set("plan", plan)
	s.set("planUntil", until)
	if _, err := updateUser(ctx, a.db, user.ID, s); err != nil {
		panic(err)
	}
	// A fresh day of limits with the new plan
	if _, err := a.db.Exec(ctx, `DELETE FROM "AiUsage" WHERE "userId" = $1`, user.ID); err != nil {
		panic(err)
	}
	slog.Info("admin switched own plan", "user", user.ID, "plan", plan)
	ok(w, map[string]string{"plan": plan})
}

// ── AI features ─────────────────────────────────────────────────────────────

// metered is the shared flow for metered AI actions: serve from cache, else
// charge one use, run, and give the use back when the model fails.
func (a *App) metered(w http.ResponseWriter, r *http.Request, kind types.AiUsageKind, plan types.Plan, key string, run func(ctx context.Context) (any, error)) {
	if hit, found := a.aiCache.get(key); found {
		ok(w, hit)
		return
	}
	ctx := r.Context()
	me := userID(r)
	allowed, err := a.consumeAiUsage(ctx, me, kind, plan)
	if err != nil {
		panic(err)
	}
	if !allowed {
		planLimit(w, "Daily AI limit reached for your plan")
		return
	}
	result, err := run(ctx)
	if err != nil || isNilResult(result) {
		if err != nil {
			slog.Error("ai feature failed", "kind", kind, "err", err)
		}
		a.refundAiUsage(ctx, me, kind)
		fail(w, http.StatusBadGateway, "AI could not answer, please try again")
		return
	}
	a.aiCache.set(key, result)
	ok(w, result)
}

func isNilResult(v any) bool {
	switch x := v.(type) {
	case nil:
		return true
	case *types.CandidateAnalysis:
		return x == nil
	case *types.CompareResult:
		return x == nil
	case *types.VacancyDraft:
		return x == nil
	case *types.ProfileReview:
		return x == nil
	}
	return false
}

func (a *App) aiUnavailable(w http.ResponseWriter) {
	fail(w, http.StatusServiceUnavailable, "AI is not configured")
}

// resolveRole is the role text for analysis and compare: a vacancy's title and
// description, or a free-text request.
func (a *App) resolveRole(ctx context.Context, vacancyID, query any) string {
	if id, _ := vacancyID.(string); id != "" {
		var title, description string
		if err := a.db.QueryRow(ctx, `SELECT "title", "description" FROM "Vacancy" WHERE "id" = $1`, id).Scan(&title, &description); err == nil {
			return title + "\n\n" + description
		}
	}
	if q, _ := query.(string); strings.TrimSpace(q) != "" {
		return prefix(strings.TrimSpace(q), 2000)
	}
	return ""
}

func (a *App) requireFeature(w http.ResponseWriter, plan types.Plan, feature types.PlanFeature) bool {
	if types.PlanHas(plan, feature) {
		return true
	}
	planLimit(w, "This feature needs a higher plan ("+string(feature)+")")
	return false
}

// POST /api/ai/analysis { candidateId, vacancyId?, query? } — Max: deep candidate analysis
func (a *App) handleAnalysis(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	plan, language := a.aiViewer(ctx, userID(r))
	if !a.requireFeature(w, plan, types.FeatureDeepAnalysis) {
		return
	}
	if !a.aiEnabled(r) {
		a.aiUnavailable(w)
		return
	}
	body, _ := readObject(r)
	var row *userRow
	if id, _ := strField(body, "candidateId"); id != "" {
		var err error
		if row, err = findUser(ctx, a.db, id); err != nil {
			panic(err)
		}
	}
	if row == nil || !row.Onboarded || row.HiddenAt != nil {
		fail(w, http.StatusNotFound, "User not found")
		return
	}
	role := a.resolveRole(ctx, body["vacancyId"], body["query"])
	key := hashKey("analysis", plan, language, row.ID, types.ISO(row.UpdatedAt), role)
	a.metered(w, r, types.UsageAnalysis, plan, key, func(ctx context.Context) (any, error) {
		u := toUser(row, userOpts{})
		return a.ai.AnalyzeCandidate(ctx, &u, role, ai.Opts{Plan: plan, Language: language})
	})
}

// POST /api/ai/compare { userIds: 2-4, vacancyId?, query? } — Max: side-by-side comparison
func (a *App) handleCompare(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	plan, language := a.aiViewer(ctx, userID(r))
	if !a.requireFeature(w, plan, types.FeatureCompare) {
		return
	}
	if !a.aiEnabled(r) {
		a.aiUnavailable(w)
		return
	}
	body, _ := readObject(r)
	var ids []string
	seen := map[string]bool{}
	list, _ := body["userIds"].([]any)
	for _, v := range list {
		if id, ok := v.(string); ok && !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	if len(ids) < 2 || len(ids) > 4 {
		fail(w, http.StatusBadRequest, "Pick 2 to 4 candidates")
		return
	}
	rows, err := a.db.Query(ctx, `SELECT `+userColumns+` FROM "User" u WHERE u."id" = ANY($1) AND `+visibleUserSQL, ids)
	if err != nil {
		panic(err)
	}
	found, err := scanUsers(rows)
	if err != nil {
		panic(err)
	}
	if len(found) != len(ids) {
		fail(w, http.StatusNotFound, "User not found")
		return
	}
	byID := map[string]*userRow{}
	for _, u := range found {
		byID[u.ID] = u
	}
	ordered := make([]*types.User, len(ids))
	keyParts := make([][2]string, len(ids))
	for i, id := range ids {
		u := toUser(byID[id], userOpts{})
		ordered[i] = &u
		keyParts[i] = [2]string{id, u.UpdatedAt}
	}
	role := a.resolveRole(ctx, body["vacancyId"], body["query"])
	key := hashKey("compare", plan, language, keyParts, role)
	a.metered(w, r, types.UsageCompare, plan, key, func(ctx context.Context) (any, error) {
		return a.ai.CompareCandidates(ctx, ordered, role, ai.Opts{Plan: plan, Language: language})
	})
}

// POST /api/ai/vacancy-draft { brief } — any plan: a whole vacancy from a few words or a pasted job description
func (a *App) handleVacancyDraft(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	plan, language := a.aiViewer(ctx, userID(r))
	if !a.aiEnabled(r) {
		a.aiUnavailable(w)
		return
	}
	body, _ := readObject(r)
	brief, _ := strField(body, "brief")
	brief = strings.TrimSpace(brief)
	if len([]rune(brief)) < 3 {
		fail(w, http.StatusBadRequest, "Describe the role in a sentence or two")
		return
	}
	key := hashKey("draft", plan, language, brief)
	a.metered(w, r, types.UsageVacancyDraft, plan, key, func(ctx context.Context) (any, error) {
		return a.ai.DraftVacancy(ctx, prefix(brief, 6000), ai.Opts{Plan: plan, Language: language})
	})
}

// POST /api/ai/profile-review — any plan: how the viewer's own profile reads to recruiters
func (a *App) handleProfileReview(w http.ResponseWriter, r *http.Request) {
	if !a.aiEnabled(r) {
		a.aiUnavailable(w)
		return
	}
	ctx := r.Context()
	plan, language := a.aiViewer(ctx, userID(r))
	row, err := findUser(ctx, a.db, userID(r))
	if err != nil {
		panic(err)
	}
	if row == nil {
		fail(w, http.StatusNotFound, "User not found")
		return
	}
	key := hashKey("review", plan, language, row.ID, types.ISO(row.UpdatedAt))
	a.metered(w, r, types.UsageProfileReview, plan, key, func(ctx context.Context) (any, error) {
		u := toUser(row, userOpts{})
		return a.ai.ReviewProfile(ctx, &u, ai.Opts{Plan: plan, Language: language})
	})
}

// POST /api/ai/resume-profile — the profile form's fields read from the
// caller's uploaded resume. Free on every plan and not metered: it runs on the
// cheapest model, once per resume text (cached), and uploads are rate limited.
func (a *App) handleResumeProfile(w http.ResponseWriter, r *http.Request) {
	if !a.aiEnabled(r) {
		a.aiUnavailable(w)
		return
	}
	ctx := r.Context()
	var text *string
	if err := a.db.QueryRow(ctx, `SELECT "resumeText" FROM "User" WHERE "id" = $1`, userID(r)).Scan(&text); err != nil {
		fail(w, http.StatusNotFound, "User not found")
		return
	}
	if text == nil || strings.TrimSpace(*text) == "" {
		fail(w, http.StatusBadRequest, "No resume text")
		return
	}
	key := hashKey("resume-profile", *text)
	if hit, found := a.aiCache.get(key); found {
		ok(w, hit)
		return
	}
	profile, err := a.ai.ExtractProfile(ctx, *text)
	if err != nil || profile == nil {
		if err != nil {
			slog.Error("ai feature failed", "kind", "resumeProfile", "err", err)
		}
		fail(w, http.StatusBadGateway, "AI could not answer, please try again")
		return
	}
	a.aiCache.set(key, profile)
	ok(w, profile)
}

// ── saved searches ──────────────────────────────────────────────────────────

const savedSearchColumns = `s."id", s."query", s."vacancyId", v."title", s."createdAt", s."lastCheckedAt", coalesce(cardinality(s."notifiedUserIds"), 0)`

func scanSavedSearch(row interface{ Scan(...any) error }) (types.SavedSearch, error) {
	var s types.SavedSearch
	var created, checked time.Time
	err := row.Scan(&s.ID, &s.Query, &s.VacancyID, &s.VacancyTitle, &created, &checked, &s.NotifiedCount)
	s.CreatedAt, s.LastCheckedAt = types.ISO(created), types.ISO(checked)
	return s, err
}

// GET /api/saved-searches
func (a *App) handleListSavedSearches(w http.ResponseWriter, r *http.Request) {
	rows, err := a.db.Query(r.Context(), `SELECT `+savedSearchColumns+` FROM "SavedSearch" s LEFT JOIN "Vacancy" v ON v."id" = s."vacancyId"
		WHERE s."userId" = $1 ORDER BY s."createdAt" DESC`, userID(r))
	if err != nil {
		panic(err)
	}
	defer rows.Close()
	out := []types.SavedSearch{}
	for rows.Next() {
		s, err := scanSavedSearch(rows)
		if err != nil {
			panic(err)
		}
		out = append(out, s)
	}
	ok(w, out)
}

// POST /api/saved-searches { query, vacancyId? } — Pro+: new matches arrive in the bot chat
func (a *App) handleCreateSavedSearch(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	me := userID(r)
	plan := a.userPlan(ctx, me)
	if !a.requireFeature(w, plan, types.FeatureSavedSearches) {
		return
	}
	body, _ := readObject(r)
	query, _ := strField(body, "query")
	query = prefix(strings.TrimSpace(query), 300)
	var vacancyID *string
	if v, _ := strField(body, "vacancyId"); v != "" {
		vacancyID = &v
	}
	if query == "" && vacancyID == nil {
		fail(w, http.StatusBadRequest, "query is required")
		return
	}
	if vacancyID != nil {
		var exists bool
		a.db.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM "Vacancy" WHERE "id" = $1)`, *vacancyID).Scan(&exists)
		if !exists {
			fail(w, http.StatusNotFound, "Vacancy not found")
			return
		}
	}
	n, err := a.count(ctx, `SELECT count(*) FROM "SavedSearch" WHERE "userId" = $1`, me)
	if err != nil {
		panic(err)
	}
	if n >= types.Limits[plan].SavedSearches {
		planLimit(w, "Saved search limit reached for your plan")
		return
	}
	// It starts from now: only people who join or update their profile later are reported
	t := now()
	s, err := scanSavedSearch(a.db.QueryRow(ctx, `WITH ins AS (
			INSERT INTO "SavedSearch" ("id", "userId", "query", "vacancyId", "notifiedUserIds", "lastCheckedAt", "createdAt")
			VALUES ($1, $2, $3, $4, '{}', $5, $5) RETURNING *)
		SELECT `+savedSearchColumns+` FROM ins s LEFT JOIN "Vacancy" v ON v."id" = s."vacancyId"`, newID(), me, query, vacancyID, t))
	if err != nil {
		panic(err)
	}
	created(w, s)
}

// DELETE /api/saved-searches/:id
func (a *App) handleDeleteSavedSearch(w http.ResponseWriter, r *http.Request) {
	if _, err := a.db.Exec(r.Context(), `DELETE FROM "SavedSearch" WHERE "id" = $1 AND "userId" = $2`, r.PathValue("id"), userID(r)); err != nil {
		panic(err)
	}
	okNull(w)
}

// POST /api/saved-searches/dev-run — run the hourly check now (dev only)
func (a *App) handleDevRunSavedSearches(w http.ResponseWriter, r *http.Request) {
	if a.devOnly(w) {
		return
	}
	checked, notified := a.runSavedSearchCheck(r.Context())
	ok(w, map[string]int{"checked": checked, "notified": notified})
}
