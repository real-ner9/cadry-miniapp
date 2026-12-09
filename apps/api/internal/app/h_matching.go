package app

import (
	"net/http"
	"time"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/search"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

const (
	matchingPool  = 300
	matchingLimit = 5
)

// GET /api/vacancies/matching: the newest vacancies that name the viewer's
// skills or title, best first. Keyword matching only, no AI.
func (a *App) handleMatchingVacancies(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var skills []string
	var title *string
	if err := a.db.QueryRow(ctx, `SELECT "skills", "title" FROM "User" WHERE "id" = $1`, userID(r)).Scan(&skills, &title); err != nil && !isNoRows(err) {
		panic(err)
	}
	out := []types.VacancyMatch{}
	if len(skills) == 0 && (title == nil || *title == "") {
		ok(w, map[string]any{"vacancies": out})
		return
	}
	rows, err := a.db.Query(ctx, `SELECT `+vacancyColumns+`, `+authorColumns+
		` FROM "Vacancy" v JOIN "User" u ON u."id" = v."userId" WHERE `+visibleVacancySQL+
		` AND v."userId" <> $1 ORDER BY v."createdAt" DESC LIMIT $2`, userID(r), matchingPool)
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
	t := ""
	if title != nil {
		t = *title
	}
	for _, m := range search.Vacancies(skills, t, texts) {
		if len(out) == matchingLimit {
			break
		}
		out = append(out, types.VacancyMatch{VacancySearchResult: pool[m.Index], Matched: m.Matched})
	}
	ok(w, map[string]any{"vacancies": out})
}
