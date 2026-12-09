package app

import (
	"context"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/ai"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/search"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

const (
	matchingPool    = 300 // newest vacancies looked at
	matchingLimit   = 10  // at most this many go first in the list
	matchingKeyword = 5   // ...and this many when only keywords decide
	fitNewest       = 40  // what the model reads: the newest vacancies
	fitByKeyword    = 15  // plus older ones that name the person's skills
	fitWait         = 12 * time.Second
)

// GET /api/vacancies/matching: the vacancies that suit the viewer, best
// first; the jobs screen puts them on top of its list. The cheapest model
// judges the fit (once per profile and set of vacancies, kept for hours);
// without AI, or when it is slow or fails, keyword matching answers.
func (a *App) handleMatchingVacancies(w http.ResponseWriter, r *http.Request) {
	ok(w, map[string]any{"vacancies": a.matchingVacancies(r.Context(), userID(r), a.aiEnabled(r), fitWait)})
}

// warmMatchingVacancies starts the AI pick in the background at sign-in, so
// it is ready by the time the person opens the jobs screen.
func (a *App) warmMatchingVacancies(id string) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	defer func() {
		if p := recover(); p != nil {
			slog.Warn("matching vacancies warm-up", "err", p)
		}
	}()
	a.matchingVacancies(ctx, id, true, 0)
}

func (a *App) matchingVacancies(ctx context.Context, viewerID string, useAI bool, wait time.Duration) []types.VacancySearchResult {
	out := []types.VacancySearchResult{}
	row, err := findUser(ctx, a.db, viewerID)
	if err != nil {
		panic(err)
	}
	if row == nil || (len(row.Skills) == 0 && strings.TrimSpace(row.Title) == "") {
		return out
	}
	rows, err := a.db.Query(ctx, `SELECT `+vacancyColumns+`, `+authorColumns+
		` FROM "Vacancy" v JOIN "User" u ON u."id" = v."userId" WHERE `+visibleVacancySQL+
		` AND v."userId" <> $1 ORDER BY v."createdAt" DESC LIMIT $2`, viewerID, matchingPool)
	if err != nil {
		panic(err)
	}
	defer rows.Close()
	pool := []types.VacancySearchResult{}
	texts := []search.VacancyText{}
	for rows.Next() {
		var res types.VacancySearchResult
		var created time.Time
		if err := rows.Scan(append(vacancyTargets(&res.Vacancy, &created), authorTargets(&res.Author)...)...); err != nil {
			panic(err)
		}
		finishVacancy(&res.Vacancy, created)
		pool = append(pool, res)
		texts = append(texts, search.VacancyText{Title: res.Title, Description: res.Description})
	}
	rows.Close()
	byKeyword := search.Vacancies(row.Skills, row.Title, texts)

	if useAI {
		// What the model reads: the newest vacancies plus older keyword matches
		picked := []int{}
		seen := map[int]bool{}
		add := func(i int) {
			if !seen[i] {
				seen[i] = true
				picked = append(picked, i)
			}
		}
		for i := 0; i < len(pool) && i < fitNewest; i++ {
			add(i)
		}
		for i := 0; i < len(byKeyword) && i < fitByKeyword; i++ {
			add(byKeyword[i].Index)
		}
		ids := make([]string, len(picked))
		briefs := make([]ai.VacancyBrief, len(picked))
		for n, i := range picked {
			v := pool[i]
			ids[n] = v.ID
			briefs[n] = ai.VacancyBrief{Title: v.Title, Type: string(v.Type), Location: v.Location, Description: v.Description}
		}
		key := hashKey("vacancy-fit", row.ID, row.Title, row.Skills, row.Experience, row.Bio, row.ResumeText, ids)
		if fits, found := a.fitVacancies(ctx, key, row, briefs, wait); found {
			for _, f := range fits {
				if len(out) < matchingLimit {
					out = append(out, pool[picked[f.Index]])
				}
			}
			return out
		}
	}
	for _, m := range byKeyword {
		if len(out) < matchingKeyword {
			out = append(out, pool[m.Index])
		}
	}
	return out
}

// fitVacancies returns the cached AI pick, or starts one (a single request
// per key, however many callers ask) and waits for it up to `wait`.
func (a *App) fitVacancies(ctx context.Context, key string, row *userRow, briefs []ai.VacancyBrief, wait time.Duration) ([]ai.VacancyFit, bool) {
	if hit, found := a.fitCache.get(key); found {
		return hit.([]ai.VacancyFit), true
	}
	a.fitMu.Lock()
	done, running := a.fitRunning[key]
	if !running {
		done = make(chan struct{})
		a.fitRunning[key] = done
		go func() {
			defer func() {
				a.fitMu.Lock()
				delete(a.fitRunning, key)
				a.fitMu.Unlock()
				close(done)
			}()
			aiCtx, cancel := context.WithTimeout(context.Background(), time.Minute)
			defer cancel()
			u := toUser(row, userOpts{})
			fits, err := a.ai.FitVacancies(aiCtx, &u, briefs)
			if err != nil || fits == nil {
				if err != nil {
					slog.Warn("ai feature failed", "kind", "vacancyFit", "err", err)
				}
				return
			}
			a.fitCache.set(key, fits)
		}()
	}
	a.fitMu.Unlock()
	if wait <= 0 {
		return nil, false
	}
	timer := time.NewTimer(wait)
	defer timer.Stop()
	select {
	case <-done:
	case <-timer.C:
	case <-ctx.Done():
	}
	if hit, found := a.fitCache.get(key); found {
		return hit.([]ai.VacancyFit), true
	}
	return nil, false
}
