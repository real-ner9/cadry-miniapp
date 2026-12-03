package app

import (
	"context"
	"errors"
	"log/slog"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/ai"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/storage"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// interviewTTL: an unfinished interview is dropped after this long, and a new
// video note updates the profile intro again.
const interviewTTL = 24 * time.Hour

type activeInterview struct {
	id        string
	title     string
	questions []string
	answered  map[int]bool
}

// nextQuestion is the first unanswered question index, -1 when all are answered.
func (i *activeInterview) nextQuestion() int {
	for n := range i.questions {
		if !i.answered[n] {
			return n
		}
	}
	return -1
}

// findActiveInterview is the application whose questions the user is answering now, if any.
func (a *App) findActiveInterview(ctx context.Context, userID string) (*activeInterview, error) {
	var it activeInterview
	err := a.db.QueryRow(ctx, `SELECT a."id", v."title", v."questions" FROM "VacancyApplication" a JOIN "Vacancy" v ON v."id" = a."vacancyId"
		WHERE a."userId" = $1 AND a."status" = 'interview' AND a."updatedAt" > $2
		ORDER BY a."updatedAt" DESC LIMIT 1`, userID, now().Add(-interviewTTL)).Scan(&it.id, &it.title, &it.questions)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	it.answered = map[int]bool{}
	rows, err := a.db.Query(ctx, `SELECT "questionIndex" FROM "InterviewAnswer" WHERE "applicationId" = $1`, it.id)
	if err != nil {
		return nil, err
	}
	idx, err := pgx.CollectRows(rows, pgx.RowTo[int])
	if err != nil {
		return nil, err
	}
	for _, n := range idx {
		it.answered[n] = true
	}
	return &it, nil
}

// startInterview starts (or restarts) answering a vacancy's questions. One
// interview at a time: starting another drops the unfinished one.
func (a *App) startInterview(ctx context.Context, vacancyID, userID string) (string, error) {
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `DELETE FROM "VacancyApplication" WHERE "userId" = $1 AND "status" = 'interview' AND "vacancyId" <> $2`, userID, vacancyID); err != nil {
		return "", err
	}
	t := now()
	var id string
	err = tx.QueryRow(ctx, `INSERT INTO "VacancyApplication" ("id", "vacancyId", "userId", "status", "createdAt", "updatedAt")
		VALUES ($1, $2, $3, 'interview', $4, $4)
		ON CONFLICT ("vacancyId", "userId") DO UPDATE SET "status" = 'interview', "updatedAt" = $4
		RETURNING "id"`, newID(), vacancyID, userID, t).Scan(&id)
	if err != nil {
		return "", err
	}
	// Restarting begins from the first question
	if _, err := tx.Exec(ctx, `DELETE FROM "InterviewAnswer" WHERE "applicationId" = $1`, id); err != nil {
		return "", err
	}
	return id, tx.Commit(ctx)
}

// saveAnswer stores the answer to one question and returns the index of the
// question after it, or -1 when that was the last.
func (a *App) saveAnswer(ctx context.Context, applicationID string, index, total int, videoURL string, thumbURL *string, duration int) (int, error) {
	t := now()
	_, err := a.db.Exec(ctx, `INSERT INTO "InterviewAnswer" ("id", "applicationId", "questionIndex", "videoUrl", "thumbUrl", "duration", "createdAt")
		VALUES ($1, $2, $3, $4, $5, $6, $7)
		ON CONFLICT ("applicationId", "questionIndex") DO UPDATE SET "videoUrl" = EXCLUDED."videoUrl", "thumbUrl" = EXCLUDED."thumbUrl",
			"duration" = EXCLUDED."duration", "transcript" = NULL`,
		newID(), applicationID, index, videoURL, thumbURL, duration, t)
	if err != nil {
		return -1, err
	}
	// Touch the application so the 24h window counts from the last answer
	if _, err := a.db.Exec(ctx, `UPDATE "VacancyApplication" SET "updatedAt" = $2 WHERE "id" = $1`, applicationID, t); err != nil {
		return -1, err
	}
	if index+1 < total {
		return index + 1, nil
	}
	return -1, nil
}

// submitInterview sends the application to the owner: count it, transcribe the
// answers, then score and notify.
func (a *App) submitInterview(ctx context.Context, applicationID string, aiAllowed bool) error {
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var vacancyID, userID, language string
	err = tx.QueryRow(ctx, `UPDATE "VacancyApplication" a SET "status" = 'submitted', "updatedAt" = $2 FROM "User" u
		WHERE a."id" = $1 AND u."id" = a."userId" RETURNING a."vacancyId", a."userId", u."language"`, applicationID, now()).Scan(&vacancyID, &userID, &language)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE "Vacancy" SET "applicationCount" = "applicationCount" + 1 WHERE "id" = $1`, vacancyID); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}

	if aiAllowed {
		a.transcribeAnswers(ctx, applicationID, lang(language))
	}
	return a.onNewApplication(ctx, vacancyID, userID, aiAllowed)
}

// transcribeAnswers transcribes every answer without a transcript; answers are short, so in parallel.
func (a *App) transcribeAnswers(ctx context.Context, applicationID, language string) {
	if a.transcriber == nil || !a.transcriber.Enabled() {
		return
	}
	rows, err := a.db.Query(ctx, `SELECT "id", "videoUrl" FROM "InterviewAnswer" WHERE "applicationId" = $1 AND "transcript" IS NULL`, applicationID)
	if err != nil {
		slog.Error("load answers", "err", err)
		return
	}
	type answer struct{ id, url string }
	list, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (answer, error) {
		var x answer
		return x, r.Scan(&x.id, &x.url)
	})
	if err != nil {
		slog.Error("load answers", "err", err)
		return
	}
	var wg sync.WaitGroup
	for _, ans := range list {
		key := storage.KeyFromMediaURL(ans.url)
		if key == "" {
			continue
		}
		wg.Add(1)
		go func() {
			defer wg.Done()
			video, err := a.s3.Download(ctx, key)
			if err != nil {
				slog.Error("download answer", "key", key, "err", err)
				return
			}
			if text, ok := a.transcriber.Transcribe(ctx, video, language); ok {
				if _, err := a.db.Exec(ctx, `UPDATE "InterviewAnswer" SET "transcript" = $2 WHERE "id" = $1`, ans.id, text); err != nil {
					slog.Error("save transcript", "err", err)
				}
			}
		}()
	}
	wg.Wait()
}

// answersFor returns the answers of applications, keyed by application id, with the question text.
func (a *App) answersFor(ctx context.Context, applicationIDs []string, questions map[string][]string) (map[string][]types.InterviewAnswer, error) {
	out := map[string][]types.InterviewAnswer{}
	if len(applicationIDs) == 0 {
		return out, nil
	}
	rows, err := a.db.Query(ctx, `SELECT "applicationId", "questionIndex", "videoUrl", "thumbUrl", "duration", "transcript"
		FROM "InterviewAnswer" WHERE "applicationId" = ANY($1) ORDER BY "questionIndex" ASC`, applicationIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var appID string
		var x types.InterviewAnswer
		if err := rows.Scan(&appID, &x.QuestionIndex, &x.VideoURL, &x.ThumbURL, &x.Duration, &x.Transcript); err != nil {
			return nil, err
		}
		if qs := questions[appID]; x.QuestionIndex < len(qs) {
			x.Question = qs[x.QuestionIndex]
		}
		out[appID] = append(out[appID], x)
	}
	return out, rows.Err()
}

// describeAnswers is the answers as text for Claude: what the candidate said to each question.
func describeAnswers(answers []types.InterviewAnswer) string {
	var lines []string
	for _, x := range answers {
		if x.Transcript != nil && *x.Transcript != "" {
			lines = append(lines, "Q: "+x.Question+"\nA: "+*x.Transcript)
		}
	}
	return strings.Join(lines, "\n")
}

// ── applicant scoring ───────────────────────────────────────────────────────

type vacancyRef struct {
	id, title, description, userID string
	questions                      []string
}

// scoreUnscoredApplicants scores the vacancy's applicants Claude hasn't scored
// yet and stores the result, so each applicant costs one ranking. No-op when
// the owner's plan doesn't include applicant scoring.
func (a *App) scoreUnscoredApplicants(ctx context.Context, v vacancyRef) error {
	if a.ai == nil {
		return nil
	}
	plan, language := a.aiViewer(ctx, v.userID)
	if !types.PlanHas(plan, types.FeatureApplicantScoring) {
		return nil
	}
	rows, err := a.db.Query(ctx, `SELECT a."id", `+userColumns+` FROM "VacancyApplication" a JOIN "User" u ON u."id" = a."userId"
		WHERE a."vacancyId" = $1 AND a."status" = 'submitted' AND a."aiScore" IS NULL
		ORDER BY a."createdAt" ASC LIMIT $2`, v.id, ai.PoolSize)
	if err != nil {
		return err
	}
	type pending struct {
		appID string
		user  *userRow
	}
	var list []pending
	for rows.Next() {
		var appID string
		u := &userRow{}
		targets := append([]any{&appID}, userScanTargets(u)...)
		if err := rows.Scan(targets...); err != nil {
			rows.Close()
			return err
		}
		list = append(list, pending{appID, u})
	}
	rows.Close()
	if err := rows.Err(); err != nil || len(list) == 0 {
		return err
	}

	appIDs := make([]string, len(list))
	qs := map[string][]string{}
	for i, p := range list {
		appIDs[i] = p.appID
		qs[p.appID] = v.questions
	}
	answers, err := a.answersFor(ctx, appIDs, qs)
	if err != nil {
		return err
	}
	said := map[string]string{}
	users := make([]*types.User, len(list))
	for i, p := range list {
		if text := describeAnswers(answers[p.appID]); text != "" {
			said[p.user.ID] = text
		}
		u := toUser(p.user, userOpts{})
		users[i] = &u
	}

	matches, ok, err := a.ai.Rank(ctx, v.title+"\n\n"+v.description, users, ai.RankOpts{Opts: ai.Opts{Plan: plan, Language: language}, ScoreAll: true, Answers: said})
	if err != nil || !ok {
		return err
	}
	byUser := map[string]ai.Match{}
	for _, m := range matches {
		byUser[m.ID] = m
	}
	batch := &pgx.Batch{}
	t := now()
	for _, p := range list {
		// A candidate Claude left out despite "score everyone" is a non-fit
		m := byUser[p.user.ID]
		batch.Queue(`UPDATE "VacancyApplication" SET "aiScore" = $2, "aiReason" = $3, "updatedAt" = $4 WHERE "id" = $1`, p.appID, m.Score, m.Reason, t)
	}
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err := tx.SendBatch(ctx, batch).Close(); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

// onNewApplication tells the vacancy owner about a new applicant in the bot
// chat; on plans with applicant scoring the message carries Claude's score.
func (a *App) onNewApplication(ctx context.Context, vacancyID, applicantID string, aiAllowed bool) error {
	var v vacancyRef
	var ownerTG int64
	var ownerLang string
	err := a.db.QueryRow(ctx, `SELECT v."id", v."title", v."description", v."userId", v."questions", u."telegramId", u."language"
		FROM "Vacancy" v JOIN "User" u ON u."id" = v."userId" WHERE v."id" = $1`, vacancyID).
		Scan(&v.id, &v.title, &v.description, &v.userID, &v.questions, &ownerTG, &ownerLang)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	var name *string
	var first string
	err = a.db.QueryRow(ctx, `SELECT "name", "tgFirstName" FROM "User" WHERE "id" = $1`, applicantID).Scan(&name, &first)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	display := first
	if name != nil {
		display = *name
	}

	if aiAllowed {
		if err := a.scoreUnscoredApplicants(ctx, v); err != nil {
			slog.Error("applicant scoring failed", "err", err)
		}
	}

	var score *int
	var reason *string
	_ = a.db.QueryRow(ctx, `SELECT "aiScore", "aiReason" FROM "VacancyApplication" WHERE "vacancyId" = $1 AND "userId" = $2`, vacancyID, applicantID).Scan(&score, &reason)
	scored := score != nil && reason != nil && *reason != ""

	a.notifyUser(ctx, ownerTG, ownerLang, func(m *botStrings) string {
		if scored {
			return m.newApplicantScored(display, v.title, *score, *reason)
		}
		return m.newApplicant(display, v.title)
	}, &appButton{label: "openApplicants", path: "/?tab=people&vacancy=" + vacancyID})
	return nil
}

// ── saved searches ──────────────────────────────────────────────────────────

// Only strong matches are worth a bot message.
const (
	notifyMinScore = 60
	maxNotifyLines = 5
)

// runSavedSearchCheck checks every saved search against profiles created or
// edited since its last check and messages the owner about strong new
// matches. Claude only runs for searches that have new candidates.
func (a *App) runSavedSearchCheck(ctx context.Context) (checked, notified int) {
	if a.ai == nil || !a.savedSearchMu.TryLock() {
		return 0, 0
	}
	defer a.savedSearchMu.Unlock()

	type saved struct {
		id, userID, query  string
		vacancyID          *string
		notified           []string
		lastChecked        time.Time
		plan               string
		planUntil          *time.Time
		language           string
		telegramID         int64
		vacTitle, vacDescr *string
	}
	rows, err := a.db.Query(ctx, `SELECT s."id", s."userId", s."query", s."vacancyId", s."notifiedUserIds", s."lastCheckedAt",
		u."plan", u."planUntil", u."language", u."telegramId", v."title", v."description"
		FROM "SavedSearch" s JOIN "User" u ON u."id" = s."userId" LEFT JOIN "Vacancy" v ON v."id" = s."vacancyId"`)
	if err != nil {
		slog.Error("saved searches: load", "err", err)
		return 0, 0
	}
	list, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (saved, error) {
		var s saved
		err := r.Scan(&s.id, &s.userID, &s.query, &s.vacancyID, &s.notified, &s.lastChecked, &s.plan, &s.planUntil, &s.language, &s.telegramID, &s.vacTitle, &s.vacDescr)
		return s, err
	})
	if err != nil {
		slog.Error("saved searches: load", "err", err)
		return 0, 0
	}

	for _, s := range list {
		plan := effectivePlan(s.plan, s.planUntil)
		if !types.PlanHas(plan, types.FeatureSavedSearches) {
			continue
		}
		startedAt := now()
		exclude := append([]string{s.userID}, s.notified...)
		freshRows, err := a.db.Query(ctx, `SELECT `+userColumns+` FROM "User" u WHERE `+visibleUserSQL+`
			AND u."updatedAt" > $1 AND NOT (u."id" = ANY($2)) ORDER BY u."updatedAt" DESC LIMIT $3`, s.lastChecked, exclude, ai.PoolSize)
		if err != nil {
			slog.Error("saved search: candidates", "id", s.id, "err", err)
			continue
		}
		fresh, err := scanUsers(freshRows)
		if err != nil {
			slog.Error("saved search: candidates", "id", s.id, "err", err)
			continue
		}
		if _, err := a.db.Exec(ctx, `UPDATE "SavedSearch" SET "lastCheckedAt" = $2 WHERE "id" = $1`, s.id, startedAt); err != nil {
			slog.Error("saved search: touch", "err", err)
		}
		if len(fresh) == 0 {
			continue
		}
		checked++

		query := s.query
		if s.vacTitle != nil {
			query = s.query + "\n\n" + *s.vacTitle + "\n\n" + deref(s.vacDescr)
		}
		users := make([]*types.User, len(fresh))
		byID := map[string]*userRow{}
		for i, r := range fresh {
			u := toUser(r, userOpts{})
			users[i] = &u
			byID[r.ID] = r
		}
		matches, ok, err := a.ai.Rank(ctx, query, users, ai.RankOpts{Opts: ai.Opts{Plan: plan, Language: lang(s.language)}})
		if err != nil || !ok {
			if err != nil {
				slog.Error("saved search: ranking failed", "id", s.id, "err", err)
			}
			continue
		}
		var strong []ai.Match
		for _, m := range matches {
			if m.Score >= notifyMinScore {
				strong = append(strong, m)
			}
		}
		if len(strong) == 0 {
			continue
		}
		var lines []string
		ids := make([]string, len(strong))
		for i, m := range strong {
			ids[i] = m.ID
			if i >= maxNotifyLines {
				continue
			}
			u := byID[m.ID]
			name := u.TgFirstName
			if u.Name != nil {
				name = *u.Name
			}
			line := "• " + name
			if u.Title != "" {
				line += ", " + u.Title
			}
			lines = append(lines, line+" — "+itoa(m.Score)+"%")
		}
		if _, err := a.db.Exec(ctx, `UPDATE "SavedSearch" SET "notifiedUserIds" = array_cat(coalesce("notifiedUserIds", '{}'), $2) WHERE "id" = $1`, s.id, ids); err != nil {
			slog.Error("saved search: mark notified", "err", err)
		}
		path := "/?tab=ai"
		if s.vacancyID != nil {
			path = "/?tab=ai&vacancy=" + *s.vacancyID
		}
		q := s.query
		a.notifyUser(ctx, s.telegramID, s.language, func(m *botStrings) string { return m.savedSearchMatches(q, lines) }, &appButton{label: "openSearch", path: path})
		notified++
	}
	return checked, notified
}
