package app

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/search"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/tg"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

var vacancyTypes = map[string]bool{"fulltime": true, "parttime": true, "contract": true, "freelance": true}

// cleanQuestions keeps up to MaxVacancyQuestions non-empty, trimmed questions.
func cleanQuestions(input any) []string {
	list, _ := input.([]any)
	out := []string{}
	for _, item := range list {
		s, ok := item.(string)
		if !ok {
			continue
		}
		if s = cut(s, types.MaxQuestionLength); s != "" {
			out = append(out, s)
		}
		if len(out) == types.MaxVacancyQuestions {
			break
		}
	}
	return out
}

// jsString is String(v) for the JSON values a body can carry.
func jsString(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case nil:
		return ""
	case float64:
		return strings.TrimSuffix(strings.TrimRight(fmt.Sprintf("%f", x), "0"), ".")
	default:
		return fmt.Sprint(x)
	}
}

func (a *App) loadVacancy(ctx context.Context, id string) (*types.Vacancy, error) {
	var v types.Vacancy
	var created time.Time
	err := a.db.QueryRow(ctx, `SELECT `+vacancyColumns+` FROM "Vacancy" v WHERE v."id" = $1`, id).Scan(vacancyTargets(&v, &created)...)
	if isNoRows(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	finishVacancy(&v, created)
	return &v, nil
}

// GET /api/vacancies?userId=&limit=&offset=
func (a *App) handleListVacancies(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	owner := r.URL.Query().Get("userId")
	limit := min(queryInt(r, "limit", 50), 100)
	offset := max(queryInt(r, "offset", 0), 0)
	viewer := a.optionalUserID(r)

	where := "true"
	args := []any{}
	if owner != "" {
		args = append(args, owner)
		where = `v."userId" = $1`
	}
	// Owners still see their own hidden vacancies
	if owner == "" || owner != viewer {
		where += " AND " + visibleVacancySQL
	}
	args = append(args, limit, offset)
	n := len(args)
	rows, err := a.db.Query(ctx, fmt.Sprintf(`SELECT %s FROM "Vacancy" v JOIN "User" u ON u."id" = v."userId" WHERE %s
		ORDER BY v."createdAt" DESC LIMIT $%d OFFSET $%d`, vacancyColumns, where, n-1, n), args...)
	if err != nil {
		panic(err)
	}
	defer rows.Close()
	out := []types.Vacancy{}
	for rows.Next() {
		var v types.Vacancy
		var created time.Time
		if err := rows.Scan(vacancyTargets(&v, &created)...); err != nil {
			panic(err)
		}
		finishVacancy(&v, created)
		out = append(out, v)
	}
	ok(w, out)
}

// GET /api/vacancies/:id — one vacancy with its author (+ the viewer's application)
func (a *App) handleGetVacancy(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := r.PathValue("id")
	viewer := a.optionalUserID(r)

	var d types.VacancyDetail
	var created time.Time
	var vacancyHidden, authorHidden *time.Time
	targets := append(vacancyTargets(&d.Vacancy, &created), authorTargets(&d.Author)...)
	targets = append(targets, &vacancyHidden, &authorHidden)
	err := a.db.QueryRow(ctx, `SELECT `+vacancyColumns+`, `+authorColumns+`, v."hiddenAt", u."hiddenAt"
		FROM "Vacancy" v JOIN "User" u ON u."id" = v."userId" WHERE v."id" = $1`, id).Scan(targets...)
	if err != nil && !isNoRows(err) {
		panic(err)
	}
	if isNoRows(err) || ((vacancyHidden != nil || authorHidden != nil) && d.UserID != viewer) {
		fail(w, http.StatusNotFound, "Vacancy not found")
		return
	}
	finishVacancy(&d.Vacancy, created)

	if viewer != "" {
		var status *string
		err := a.db.QueryRow(ctx, `SELECT "status" FROM "VacancyApplication" WHERE "vacancyId" = $1 AND "userId" = $2`, id, viewer).Scan(&status)
		if err != nil && !isNoRows(err) {
			panic(err)
		}
		d.Applied = types.Some(status != nil && *status == "submitted")
		d.ApplicationStatus = types.OptPtr(status)
	}
	ok(w, d)
}

// POST /api/vacancies
func (a *App) handleCreateVacancy(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	id := userID(r)
	body, _ := readObject(r)
	title, _ := strField(body, "title")
	description, _ := strField(body, "description")
	title, description = strings.TrimSpace(title), strings.TrimSpace(description)
	if title == "" || description == "" {
		fail(w, http.StatusBadRequest, "title and description are required")
		return
	}
	plan := a.userPlan(ctx, id)
	n, err := a.count(ctx, `SELECT count(*) FROM "Vacancy" WHERE "userId" = $1`, id)
	if err != nil {
		panic(err)
	}
	if n >= types.Limits[plan].Vacancies {
		planLimit(w, "Vacancy limit reached for your plan")
		return
	}
	vt, _ := strField(body, "type")
	if !vacancyTypes[vt] {
		vt = "fulltime"
	}
	location, _ := strField(body, "location")
	// The dialog and the form send the facts; a vacancy that comes without them is read by the tagger once.
	// Test traffic never reaches a model, so its vacancies count as tagged.
	facts, sent := factsFromBody(body)
	facts = guessFacts(title, location, facts)
	var taggedAt *time.Time
	if (sent && !facts.Empty()) || !a.aiEnabled(r) {
		t := now()
		taggedAt = &t
	}
	salaryFrom, salaryTo, currency, format, grade, skills := factColumns(facts)
	var v types.Vacancy
	var created time.Time
	err = a.db.QueryRow(ctx, `INSERT INTO "Vacancy" AS v ("id", "userId", "title", "description", "type", "location", "questions", "createdAt",
			"salaryFrom", "salaryTo", "currency", "format", "grade", "skills", "taggedAt")
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING `+vacancyColumns,
		newID(), id, prefix(title, 120), prefix(description, 5000), vt, cut(location, 80), cleanQuestions(body["questions"]), now(),
		salaryFrom, salaryTo, currency, format, grade, skills, taggedAt).
		Scan(vacancyTargets(&v, &created)...)
	if err != nil {
		panic(err)
	}
	finishVacancy(&v, created)
	if taggedAt == nil {
		go a.tagVacancies(context.WithoutCancel(ctx))
	}
	writeJSON(w, http.StatusCreated, types.Response{Success: true, Data: v})
}

// ownVacancy loads the vacancy owner and answers 404/403 itself; ok=false stops the handler.
func (a *App) ownVacancy(w http.ResponseWriter, r *http.Request, id string) bool {
	var owner string
	err := a.db.QueryRow(r.Context(), `SELECT "userId" FROM "Vacancy" WHERE "id" = $1`, id).Scan(&owner)
	if isNoRows(err) {
		fail(w, http.StatusNotFound, "Vacancy not found")
		return false
	}
	if err != nil {
		panic(err)
	}
	if owner != userID(r) {
		fail(w, http.StatusForbidden, "Forbidden")
		return false
	}
	return true
}

// PATCH /api/vacancies/:id — owner only; fields left out stay as they are
func (a *App) handleUpdateVacancy(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !a.ownVacancy(w, r, id) {
		return
	}
	body, valid := readObject(r)
	if !valid {
		fail(w, http.StatusBadRequest, "Invalid body")
		return
	}
	s := &setter{}
	if v, present := body["title"]; present {
		title := strings.TrimSpace(jsString(v))
		if title == "" {
			fail(w, http.StatusBadRequest, "title is required")
			return
		}
		s.set("title", prefix(title, 120))
	}
	if v, present := body["description"]; present {
		description := strings.TrimSpace(jsString(v))
		if description == "" {
			fail(w, http.StatusBadRequest, "description is required")
			return
		}
		s.set("description", prefix(description, 5000))
	}
	if v, present := body["type"]; present {
		t, _ := v.(string)
		if !vacancyTypes[t] {
			fail(w, http.StatusBadRequest, "Unknown vacancy type")
			return
		}
		s.set("type", t)
	}
	if v, present := body["location"]; present {
		s.set("location", cut(jsString(v), 80))
	}
	if v, present := body["questions"]; present {
		s.set("questions", cleanQuestions(v))
	}
	// What the author sets by hand is final: the tagger leaves the vacancy alone after this
	if facts, sent := factsFromBody(body); sent {
		salaryFrom, salaryTo, currency, format, grade, skills := factColumns(facts)
		has := func(k string) bool { _, present := body[k]; return present }
		if has("salaryFrom") || has("salaryTo") || has("currency") {
			s.set("salaryFrom", salaryFrom)
			s.set("salaryTo", salaryTo)
			s.set("currency", currency)
		}
		if has("format") {
			s.set("format", format)
		}
		if has("grade") {
			s.set("grade", grade)
		}
		if has("skills") {
			s.set("skills", skills)
		}
		s.set("taggedAt", now())
	}
	ctx := r.Context()
	if len(s.cols) > 0 {
		s.args = append(s.args, id)
		if _, err := a.db.Exec(ctx, `UPDATE "Vacancy" SET `+strings.Join(s.cols, ", ")+fmt.Sprintf(` WHERE "id" = $%d`, len(s.args)), s.args...); err != nil {
			panic(err)
		}
	}
	v, err := a.loadVacancy(ctx, id)
	if err != nil {
		panic(err)
	}
	ok(w, v)
}

// DELETE /api/vacancies/:id — owner only
func (a *App) handleDeleteVacancy(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !a.ownVacancy(w, r, id) {
		return
	}
	if _, err := a.db.Exec(r.Context(), `DELETE FROM "Vacancy" WHERE "id" = $1`, id); err != nil {
		panic(err)
	}
	okNull(w)
}

// POST /api/vacancies/:id/apply — apply, or withdraw an application or an
// unfinished interview. A vacancy with questions starts an interview: the bot
// asks them and the application reaches the owner once every one is answered.
func (a *App) handleApply(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	vacancyID := r.PathValue("id")
	me := userID(r)

	var owner, title string
	var questions []string
	var count int
	err := a.db.QueryRow(ctx, `SELECT v."userId", v."title", v."questions", v."applicationCount" FROM "Vacancy" v JOIN "User" u ON u."id" = v."userId"
		WHERE v."id" = $1 AND `+visibleVacancySQL, vacancyID).Scan(&owner, &title, &questions, &count)
	if isNoRows(err) {
		fail(w, http.StatusNotFound, "Vacancy not found")
		return
	}
	if err != nil {
		panic(err)
	}
	if owner == me {
		fail(w, http.StatusBadRequest, "Cannot apply to your own vacancy")
		return
	}

	var existingID, existingStatus string
	err = a.db.QueryRow(ctx, `SELECT "id", "status" FROM "VacancyApplication" WHERE "vacancyId" = $1 AND "userId" = $2`, vacancyID, me).Scan(&existingID, &existingStatus)
	if err != nil && !isNoRows(err) {
		panic(err)
	}
	if err == nil {
		tx, err := a.db.Begin(ctx)
		if err != nil {
			panic(err)
		}
		defer tx.Rollback(ctx)
		if _, err := tx.Exec(ctx, `DELETE FROM "VacancyApplication" WHERE "id" = $1`, existingID); err != nil {
			panic(err)
		}
		if existingStatus == "submitted" {
			if err := tx.QueryRow(ctx, `UPDATE "Vacancy" SET "applicationCount" = "applicationCount" - 1 WHERE "id" = $1 RETURNING "applicationCount"`, vacancyID).Scan(&count); err != nil {
				panic(err)
			}
			count = max(0, count)
		}
		if err := tx.Commit(ctx); err != nil {
			panic(err)
		}
		ok(w, types.ApplyResult{Applied: false, ApplicationCount: count})
		return
	}

	if len(questions) > 0 {
		var telegramID int64
		var language string
		if err := a.db.QueryRow(ctx, `SELECT "telegramId", "language" FROM "User" WHERE "id" = $1`, me).Scan(&telegramID, &language); err != nil {
			panic(err)
		}
		if _, err := a.startInterview(ctx, vacancyID, me); err != nil {
			panic(err)
		}
		if err := a.sendInterviewQuestion(ctx, telegramID, language, title, questions, 0); err != nil && !tg.IsAPIError(err, 403, 400) {
			// 403 / 400: the person blocked the bot or never started it (the page sends them there anyway)
			slog.Error("apply: could not send the first question", "err", err)
		}
		ok(w, types.ApplyResult{Applied: false, ApplicationCount: count, Interview: &types.InterviewInfo{BotURL: a.botURL(), Questions: len(questions)}})
		return
	}

	tx, err := a.db.Begin(ctx)
	if err != nil {
		panic(err)
	}
	defer tx.Rollback(ctx)
	t := now()
	if _, err := tx.Exec(ctx, `INSERT INTO "VacancyApplication" ("id", "vacancyId", "userId", "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, $4)`,
		newID(), vacancyID, me, t); err != nil {
		panic(err)
	}
	if err := tx.QueryRow(ctx, `UPDATE "Vacancy" SET "applicationCount" = "applicationCount" + 1 WHERE "id" = $1 RETURNING "applicationCount"`, vacancyID).Scan(&count); err != nil {
		panic(err)
	}
	if err := tx.Commit(ctx); err != nil {
		panic(err)
	}
	// Scoring and the owner's bot message run after the response; applying stays instant
	aiAllowed := a.aiEnabled(r)
	background(r, "new application follow-up", func(ctx context.Context) error {
		return a.onNewApplication(a.quietIfTest(ctx, r), vacancyID, me, aiAllowed)
	})
	ok(w, types.ApplyResult{Applied: true, ApplicationCount: count})
}

// POST /api/vacancies/:id/interview/remind — resend the next unanswered question
// and return the bot link, for "continue in the bot" after leaving the chat
func (a *App) handleInterviewRemind(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	vacancyID := r.PathValue("id")
	me := userID(r)
	var appID, status, title, language string
	var questions []string
	var telegramID int64
	err := a.db.QueryRow(ctx, `SELECT a."id", a."status", v."title", v."questions", u."telegramId", u."language"
		FROM "VacancyApplication" a JOIN "Vacancy" v ON v."id" = a."vacancyId" JOIN "User" u ON u."id" = a."userId"
		WHERE a."vacancyId" = $1 AND a."userId" = $2`, vacancyID, me).Scan(&appID, &status, &title, &questions, &telegramID, &language)
	if err != nil && !isNoRows(err) {
		panic(err)
	}
	if isNoRows(err) || status != "interview" {
		fail(w, http.StatusNotFound, "No open interview")
		return
	}
	answered := map[int]bool{}
	rows, err := a.db.Query(ctx, `SELECT "questionIndex" FROM "InterviewAnswer" WHERE "applicationId" = $1`, appID)
	if err != nil {
		panic(err)
	}
	for rows.Next() {
		var n int
		rows.Scan(&n)
		answered[n] = true
	}
	rows.Close()
	next := -1
	for i := range questions {
		if !answered[i] {
			next = i
			break
		}
	}
	// Keep the 24h window open from the moment they came back
	if _, err := a.db.Exec(ctx, `UPDATE "VacancyApplication" SET "updatedAt" = $2 WHERE "id" = $1`, appID, now()); err != nil {
		panic(err)
	}
	if next >= 0 {
		if err := a.sendInterviewQuestion(ctx, telegramID, language, title, questions, next); err != nil {
			slog.Error("apply: could not resend the question", "err", err)
		}
	}
	ok(w, map[string]*string{"botUrl": a.botURL()})
}

// POST /api/vacancies/:id/dev-answers { transcripts? } — dev only: answer the
// viewer's open interview with the sample video note, as if recorded in the bot
func (a *App) handleDevAnswers(w http.ResponseWriter, r *http.Request) {
	if a.devOnly(w) {
		return
	}
	ctx := r.Context()
	var appID, status string
	var questions []string
	err := a.db.QueryRow(ctx, `SELECT a."id", a."status", v."questions" FROM "VacancyApplication" a JOIN "Vacancy" v ON v."id" = a."vacancyId"
		WHERE a."vacancyId" = $1 AND a."userId" = $2`, r.PathValue("id"), userID(r)).Scan(&appID, &status, &questions)
	if err != nil && !isNoRows(err) {
		panic(err)
	}
	if isNoRows(err) || status != "interview" {
		fail(w, http.StatusBadRequest, "No open interview")
		return
	}
	var body struct {
		Transcripts []string `json:"transcripts"`
	}
	readJSON(r, &body)
	for i := range questions {
		if _, err := a.saveAnswer(ctx, appID, i, len(questions), sampleVideo, strp(sampleThumb), 12); err != nil {
			panic(err)
		}
		if i < len(body.Transcripts) && body.Transcripts[i] != "" {
			if _, err := a.db.Exec(ctx, `UPDATE "InterviewAnswer" SET "transcript" = $3 WHERE "applicationId" = $1 AND "questionIndex" = $2`,
				appID, i, body.Transcripts[i]); err != nil {
				panic(err)
			}
		}
	}
	if err := a.submitInterview(a.quietIfTest(ctx, r), appID, a.aiEnabled(r)); err != nil {
		panic(err)
	}
	okNull(w)
}

// GET /api/vacancies/:id/applicants?q= — the vacancy owner's applicants
func (a *App) handleApplicants(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	vacancyID := r.PathValue("id")
	me := userID(r)
	var v vacancyRef
	err := a.db.QueryRow(ctx, `SELECT "id", "userId", "title", "description", "questions" FROM "Vacancy" WHERE "id" = $1`, vacancyID).
		Scan(&v.id, &v.userID, &v.title, &v.description, &v.questions)
	if isNoRows(err) {
		fail(w, http.StatusNotFound, "Vacancy not found")
		return
	}
	if err != nil {
		panic(err)
	}
	if v.userID != me {
		fail(w, http.StatusForbidden, "Forbidden")
		return
	}

	// Applicants from before the owner upgraded (or whose scoring failed) get scored on first open
	if a.aiEnabled(r) {
		if err := a.scoreUnscoredApplicants(ctx, v); err != nil {
			slog.Error("applicant scoring failed", "err", err)
		}
	}

	type application struct {
		id        string
		userID    string
		createdAt time.Time
		aiScore   *int
		aiReason  *string
		summary   summaryRow
		bio       string
		exp       int
		avail     string
	}
	rows, err := a.db.Query(ctx, `SELECT a."id", a."userId", a."createdAt", a."aiScore", a."aiReason", `+summaryColumns+`, u."bio", u."experience", u."availability"
		FROM "VacancyApplication" a JOIN "User" u ON u."id" = a."userId"
		WHERE a."vacancyId" = $1 AND a."status" = 'submitted' AND u."hiddenAt" IS NULL
		ORDER BY a."createdAt" ASC`, vacancyID)
	if err != nil {
		panic(err)
	}
	var apps []*application
	for rows.Next() {
		x := &application{}
		targets := append([]any{&x.id, &x.userID, &x.createdAt, &x.aiScore, &x.aiReason}, x.summary.scanTargets()...)
		targets = append(targets, &x.bio, &x.exp, &x.avail)
		if err := rows.Scan(targets...); err != nil {
			rows.Close()
			panic(err)
		}
		apps = append(apps, x)
	}
	rows.Close()

	appIDs := make([]string, len(apps))
	userIDs := make([]string, len(apps))
	questions := map[string][]string{}
	candidates := make([]search.Candidate, len(apps))
	for i, x := range apps {
		appIDs[i], userIDs[i] = x.id, x.userID
		questions[x.id] = v.questions
		candidates[i] = search.Candidate{ID: x.userID, Skills: x.summary.Skills, Title: x.summary.Title, Location: x.summary.Location,
			Bio: x.bio, Experience: x.exp, Availability: x.avail}
	}
	answers, err := a.answersFor(ctx, appIDs, questions)
	if err != nil {
		panic(err)
	}
	stages, err := a.shortlistStages(ctx, me, userIDs)
	if err != nil {
		panic(err)
	}

	// Score applicants against the vacancy itself, plus an optional refinement query
	var parts []string
	for _, p := range []string{r.URL.Query().Get("q"), v.title, v.description} {
		if p != "" {
			parts = append(parts, p)
		}
	}
	keyword := map[string]search.Scored{}
	for _, s := range search.Users(candidates, strings.Join(parts, " "), nil) {
		keyword[s.Candidate.ID] = s
	}

	out := make([]types.VacancyApplicant, len(apps))
	for i, x := range apps {
		s, hasKeyword := keyword[x.userID]
		item := types.VacancyApplicant{
			UserID:    x.userID,
			AppliedAt: types.ISO(x.createdAt),
			AiScored:  x.aiScore != nil,
			Answers:   answers[x.id],
		}
		switch {
		case x.aiScore != nil:
			item.Score, item.MatchReason = *x.aiScore, deref(x.aiReason)
		case hasKeyword:
			item.Score, item.MatchReason = s.Score, s.MatchReason
		}
		if item.Answers == nil {
			item.Answers = []types.InterviewAnswer{}
		}
		summary := toSummary(&x.summary)
		summary.Shortlist = stageRef(stageOf(stages, x.userID))
		item.User = types.ApplicantUser{UserSummary: summary, Experience: x.exp, Availability: x.avail}
		out[i] = item
	}
	// Applicants the owner has already answered show their username
	ids := make([]string, len(out))
	for i := range out {
		ids[i] = out[i].UserID
	}
	open := a.openContacts(ctx, userID(r), ids)
	for i := range out {
		if name, yes := open[out[i].UserID]; yes {
			out[i].User.TgUsername = name
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Score > out[j].Score })
	ok(w, map[string]any{"applicants": out})
}

// GET /api/vacancies/:id/applied — the viewer's application: sent, or an interview in progress
func (a *App) handleApplied(w http.ResponseWriter, r *http.Request) {
	var status *string
	err := a.db.QueryRow(r.Context(), `SELECT "status" FROM "VacancyApplication" WHERE "vacancyId" = $1 AND "userId" = $2`, r.PathValue("id"), userID(r)).Scan(&status)
	if err != nil && !isNoRows(err) {
		panic(err)
	}
	ok(w, map[string]any{"applied": status != nil && *status == "submitted", "status": status})
}
