package app

import (
	"log/slog"
	"net/http"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/ai"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/geo"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/search"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// minScore keeps weak matches out of the results.
const minScore = 25

// The model returns its closest candidates whatever the fit; below this they are not shown.
const minAIScore = 50

type scoredUser struct {
	user    *types.User
	score   int
	reason  string
	details *types.MatchDetails
}

// POST /api/search — AI candidate match: Claude ranks for signed-in users,
// keyword scoring otherwise (and whenever AI is off, out of quota or fails).
func (a *App) handleSearch(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Query     *string              `json:"query"`
		Filters   *types.SearchFilters `json:"filters"`
		VacancyID *string              `json:"vacancyId"`
	}
	if !readJSON(r, &body) {
		fail(w, http.StatusBadRequest, "Invalid search request")
		return
	}
	ctx := r.Context()
	viewer := a.optionalUserID(r)
	start := time.Now()

	// A selected vacancy folds its text into the query, so scoring reflects the actual role
	query := deref(body.Query)
	if body.VacancyID != nil && *body.VacancyID != "" {
		var title, description string
		if err := a.db.QueryRow(ctx, `SELECT "title", "description" FROM "Vacancy" WHERE "id" = $1`, *body.VacancyID).Scan(&title, &description); err == nil {
			if query != "" {
				query = query + " " + title + " " + description
			} else {
				query = title + " " + description
			}
		}
	}

	rows, err := a.db.Query(ctx, `SELECT `+userColumns+` FROM "User" u WHERE `+visibleUserSQL+` ORDER BY u."createdAt", u."id"`)
	if err != nil {
		panic(err)
	}
	userRows, err := scanUsers(rows)
	if err != nil {
		panic(err)
	}
	users := make([]*types.User, len(userRows))
	candidates := make([]search.Candidate, len(userRows))
	for i, row := range userRows {
		u := toUser(row, userOpts{})
		users[i] = &u
		candidates[i] = candidate(&u)
	}

	keyword := search.Users(candidates, query, body.Filters)
	scored := []scoredUser{}
	for _, s := range keyword {
		if s.Score >= minScore {
			scored = append(scored, scoredUser{user: users[s.Index], score: s.Score, reason: s.MatchReason})
		}
	}
	ranking := "keyword"
	aiLimitReached := false

	if viewer != "" && a.aiEnabled(r) && strings.TrimSpace(query) != "" {
		plan, language := a.aiViewer(ctx, viewer)

		// The keyword score decides who reaches Claude when there are more
		// candidates than fit in one request; zero-score users still qualify.
		keywordScore := map[string]int{}
		for _, s := range keyword {
			keywordScore[users[s.Index].ID] = s.Score
		}
		pool := []*types.User{}
		for i, u := range users {
			if u.ID != viewer && search.ApplyFilters(candidates[i], body.Filters) {
				pool = append(pool, u)
			}
		}
		sort.SliceStable(pool, func(i, j int) bool { return keywordScore[pool[i].ID] > keywordScore[pool[j].ID] })
		if size := ai.PoolFor(plan); len(pool) > size {
			pool = pool[:size]
		}

		poolKey := make([][2]string, len(pool))
		for i, u := range pool {
			poolKey[i] = [2]string{u.ID, u.UpdatedAt}
		}
		key := hashKey(plan, language, query, poolKey)
		var matches []ai.Match
		if hit, found := a.rankingCache.get(key); found {
			matches = hit.([]ai.Match)
		} else if allowed, err := a.consumeAiUsage(ctx, viewer, types.UsageSearch, plan); err != nil {
			panic(err)
		} else if allowed {
			request := query
			if plain := search.Plain(query); plain != "" && len(query) < 200 {
				request += "\n(in plain terms: " + plain + ")"
			}
			m, ok, err := a.ai.Rank(ctx, request, pool, ai.RankOpts{Opts: ai.Opts{Plan: plan, Language: language}})
			switch {
			case err != nil:
				slog.Error("AI match error, using keyword ranking", "err", err)
				a.refundAiUsage(ctx, viewer, types.UsageSearch)
			case !ok:
				a.refundAiUsage(ctx, viewer, types.UsageSearch)
			default:
				matches = m
				a.rankingCache.set(key, m)
			}
		} else {
			aiLimitReached = true
		}

		// An empty AI answer while keywords found people is the model giving up, not a verdict
		if matches != nil && (len(matches) > 0 || len(scored) == 0) {
			byID := map[string]*types.User{}
			for _, u := range pool {
				byID[u.ID] = u
			}
			scored = []scoredUser{}
			for _, m := range matches {
				if u := byID[m.ID]; u != nil && m.Score >= minAIScore {
					scored = append(scored, scoredUser{user: u, score: m.Score, reason: m.Reason, details: m.Details})
				}
			}
			ranking = "ai"
		}
	}

	// Never suggest the viewer to themselves
	filtered := scored[:0]
	for _, s := range scored {
		if s.user.ID != viewer {
			filtered = append(filtered, s)
		}
	}
	scored = filtered
	sort.SliceStable(scored, func(i, j int) bool { return scored[i].score > scored[j].score })

	ids := make([]string, len(scored))
	for i, s := range scored {
		ids[i] = s.user.ID
	}
	stages, err := a.shortlistStages(ctx, viewer, ids)
	if err != nil {
		panic(err)
	}
	results := make([]types.SearchResult, len(scored))
	for i, s := range scored {
		u := *s.user
		if viewer != "" {
			u.Shortlist = stageRef(stageOf(stages, u.ID))
		}
		results[i] = types.SearchResult{UserID: u.ID, Score: s.score, MatchReason: s.reason, Details: s.details, User: u}
	}
	ok(w, types.SearchResponse{
		Results: results, Query: query, TotalUsers: len(users), SearchTimeMs: time.Since(start).Milliseconds(),
		Ranking: ranking, AiLimitReached: aiLimitReached,
	})
}

// likePattern is an ILIKE pattern that matches s anywhere, with s taken literally.
func likePattern(s string) string {
	s = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
	return "%" + s + "%"
}

// GET /api/search/people?q=&limit=&offset= — keyword people search
func (a *App) handleSearchPeople(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	query := strings.TrimSpace(r.URL.Query().Get("q"))
	limit := min(queryInt(r, "limit", 30), 60)
	offset := max(queryInt(r, "offset", 0), 0)
	viewer := a.optionalUserID(r)

	where := visibleUserSQL
	args := []any{}
	if query != "" {
		args = append(args, likePattern(query), query)
		where += ` AND (u."tgUsername" ILIKE $1 OR u."name" ILIKE $1 OR u."title" ILIKE $1 OR $2 = ANY(u."skills"))`
	}
	total, err := a.count(ctx, `SELECT count(*) FROM "User" u WHERE `+where, args...)
	if err != nil {
		slog.Error("people search", "err", err)
		fail(w, http.StatusInternalServerError, "Failed to search people")
		return
	}
	args = append(args, limit, offset)
	n := len(args)
	rows, err := a.db.Query(ctx, `SELECT `+summaryColumns+` FROM "User" u WHERE `+where+
		` ORDER BY u."verifiedAt" DESC, u."createdAt" DESC LIMIT $`+strconv.Itoa(n-1)+` OFFSET $`+strconv.Itoa(n), args...)
	if err != nil {
		slog.Error("people search", "err", err)
		fail(w, http.StatusInternalServerError, "Failed to search people")
		return
	}
	defer rows.Close()
	list := []summaryRow{}
	for rows.Next() {
		var s summaryRow
		if err := rows.Scan(s.scanTargets()...); err != nil {
			panic(err)
		}
		list = append(list, s)
	}
	ids := make([]string, len(list))
	for i := range list {
		ids[i] = list[i].ID
	}
	stages, err := a.shortlistStages(ctx, viewer, ids)
	if err != nil {
		panic(err)
	}
	users := make([]types.UserSummary, len(list))
	for i := range list {
		users[i] = toSummary(&list[i])
		if viewer != "" {
			users[i].Shortlist = stageRef(stageOf(stages, list[i].ID))
		}
	}
	ok(w, map[string]any{"users": users, "total": total})
}

// visibleVacancySQL: vacancies anyone but their owner may see.
const visibleVacancySQL = `v."hiddenAt" IS NULL AND u."hiddenAt" IS NULL`

const vacancyColumns = `v."id", v."userId", v."title", v."description", v."type", v."location", v."applicationCount", v."questions", v."createdAt",
	v."salaryFrom", v."salaryTo", v."currency", v."format", v."grade", v."skills"`
// The author's username is never part of a vacancy: contacts open through an application or a request
const authorColumns = `u."id", u."name", NULL::text, u."thumbnailUrl", u."videoNoteThumbUrl", u."title"`

func vacancyTargets(v *types.Vacancy, created *time.Time) []any {
	return []any{&v.ID, &v.UserID, &v.Title, &v.Description, &v.Type, &v.Location, &v.ApplicationCount, &v.Questions, created,
		&v.SalaryFrom, &v.SalaryTo, &v.Currency, &v.Format, &v.Grade, &v.Skills}
}

func authorTargets(a *types.VacancyAuthor) []any {
	return []any{&a.ID, &a.Name, &a.TgUsername, &a.ThumbnailURL, &a.VideoNoteThumbURL, &a.Title}
}

func finishVacancy(v *types.Vacancy, created time.Time) {
	v.CreatedAt = types.ISO(created)
	if v.Questions == nil {
		v.Questions = []string{}
	}
	if v.Skills == nil {
		v.Skills = []string{}
	}
}

// vacancySearchPool is how many vacancies a typed request is ranked over.
const vacancySearchPool = 500

// oneOf keeps the values of a comma-separated parameter that are known.
func oneOf(param string, known []string) []string {
	out := []string{}
	for _, v := range strings.Split(param, ",") {
		if v = strings.TrimSpace(v); slices.Contains(known, v) {
			out = append(out, v)
		}
	}
	return out
}

// GET /api/search/vacancies?q=&type=&format=&grade=&location=&salaryMin=&salaryCurrency=&withSalary=&limit=&offset=
//
// No AI here. Filters are SQL over the facts each vacancy carries; type,
// format and grade take several values separated by commas. salaryMin (in
// salaryCurrency, roubles by default) drops vacancies that pay less and puts
// the ones that state no pay after the rest; withSalary=1 drops those too. A
// typed request is ranked word by word (search.VacancyQuery) over the newest
// vacancies that pass the filters.
func (a *App) handleSearchVacancies(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	qs := r.URL.Query()
	limit := max(min(queryInt(r, "limit", 20), 60), 1)
	offset := max(queryInt(r, "offset", 0), 0)

	where := visibleVacancySQL
	args := []any{}
	add := func(cond string, v any) {
		args = append(args, v)
		where += " AND " + strings.ReplaceAll(cond, "$?", "$"+strconv.Itoa(len(args)))
	}
	if list := oneOf(qs.Get("type"), []string{"fulltime", "parttime", "contract", "freelance"}); len(list) > 0 {
		add(`v."type" = ANY($?)`, list)
	}
	if list := oneOf(qs.Get("format"), types.VacancyFormats); len(list) > 0 {
		add(`v."format" = ANY($?)`, list)
	}
	if list := oneOf(qs.Get("grade"), types.VacancyGrades); len(list) > 0 {
		add(`v."grade" = ANY($?)`, list)
	}
	if loc := strings.TrimSpace(qs.Get("location")); loc != "" {
		// A city is found however the vacancy spells it: "Москва" also finds "Moscow"
		patterns := []string{likePattern(loc)}
		for _, name := range geo.Names(loc) {
			patterns = append(patterns, likePattern(name))
		}
		add(`v."location" ILIKE ANY($?)`, patterns)
	}
	withSalary := qs.Get("withSalary") == "1"
	order := `v."createdAt" DESC`
	if salaryMin := queryInt(r, "salaryMin", 0); salaryMin > 0 {
		rate := fxRub()[strings.ToUpper(qs.Get("salaryCurrency"))]
		if rate == 0 {
			rate = 1
		}
		if withSalary {
			add(salaryRubSQL()+` >= $?`, float64(salaryMin)*rate)
		} else {
			add(`(`+noSalarySQL+` OR `+salaryRubSQL()+` >= $?)`, float64(salaryMin)*rate)
			order = noSalarySQL + `, ` + order
		}
	} else if withSalary {
		where += ` AND NOT ` + noSalarySQL
	}
	from := ` FROM "Vacancy" v JOIN "User" u ON u."id" = v."userId" WHERE ` + where
	scan := func(sql string, args ...any) ([]types.VacancySearchResult, bool) {
		rows, err := a.db.Query(ctx, `SELECT `+vacancyColumns+`, `+authorColumns+from+` ORDER BY `+order+sql, args...)
		if err != nil {
			slog.Error("vacancy search", "err", err)
			fail(w, http.StatusInternalServerError, "Failed to search vacancies")
			return nil, false
		}
		defer rows.Close()
		out := []types.VacancySearchResult{}
		for rows.Next() {
			var res types.VacancySearchResult
			var created time.Time
			if err := rows.Scan(append(vacancyTargets(&res.Vacancy, &created), authorTargets(&res.Author)...)...); err != nil {
				panic(err)
			}
			finishVacancy(&res.Vacancy, created)
			out = append(out, res)
		}
		return out, true
	}

	if q := strings.TrimSpace(qs.Get("q")); q != "" {
		pool, fine := scan(` LIMIT `+strconv.Itoa(vacancySearchPool), args...)
		if !fine {
			return
		}
		docs := make([]search.VacancyDoc, len(pool))
		for i, v := range pool {
			docs[i] = search.VacancyDoc{Title: v.Title, Description: v.Description, Location: v.Location, Skills: v.Skills}
			if v.Format != nil {
				docs[i].Format = *v.Format
			}
			if v.Grade != nil {
				docs[i].Grade = *v.Grade
			}
		}
		found := search.VacancyQuery(q, docs)
		out := []types.VacancySearchResult{}
		for _, i := range found[min(offset, len(found)):min(offset+limit, len(found))] {
			out = append(out, pool[i])
		}
		ok(w, map[string]any{"vacancies": out, "total": len(found)})
		return
	}

	total, err := a.count(ctx, `SELECT count(*)`+from, args...)
	if err != nil {
		slog.Error("vacancy search", "err", err)
		fail(w, http.StatusInternalServerError, "Failed to search vacancies")
		return
	}
	n := len(args)
	out, fine := scan(` LIMIT $`+strconv.Itoa(n+1)+` OFFSET $`+strconv.Itoa(n+2), append(args, limit, offset)...)
	if !fine {
		return
	}
	ok(w, map[string]any{"vacancies": out, "total": total})
}

// GET /api/geo/cities?q= — city suggestions for the location fields, from the
// list built into the binary: up to 8, largest first, matched in Russian or English.
func (a *App) handleCities(w http.ResponseWriter, r *http.Request) {
	ok(w, map[string]any{"cities": geo.Search(prefix(r.URL.Query().Get("q"), 60), 8)})
}
