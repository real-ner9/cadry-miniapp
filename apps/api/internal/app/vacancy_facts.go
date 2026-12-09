package app

import (
	"context"
	"log/slog"
	"os"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// The facts of a vacancy (pay, format, level, stack) are filled in once, when
// it is posted: by the author in the form, by the assistant in the dialog, or
// by the tagger below for a vacancy written by hand. Job seekers filter on
// them with plain SQL, so looking for work costs no AI.

var factFields = []string{"salaryFrom", "salaryTo", "currency", "format", "grade", "skills"}

// factsFromBody reads the facts a request carries; `sent` is false when it
// carries none of the fields at all.
func factsFromBody(body map[string]any) (facts types.VacancyFacts, sent bool) {
	for _, k := range factFields {
		if _, present := body[k]; present {
			sent = true
		}
	}
	if n, ok := body["salaryFrom"].(float64); ok {
		facts.SalaryFrom = int(n)
	}
	if n, ok := body["salaryTo"].(float64); ok {
		facts.SalaryTo = int(n)
	}
	facts.Currency, _ = strField(body, "currency")
	facts.Format, _ = strField(body, "format")
	facts.Grade, _ = strField(body, "grade")
	if list, ok := body["skills"].([]any); ok {
		for _, item := range list {
			if s, ok := item.(string); ok {
				facts.Skills = append(facts.Skills, s)
			}
		}
	}
	return facts.Clean(), sent
}

var (
	remoteWords = regexp.MustCompile(`(?i)удал[её]нн|удал[её]нк|remote|дистанционн`)
	hybridWords = regexp.MustCompile(`(?i)гибрид|hybrid`)
	gradeTitles = []struct {
		grade string
		re    *regexp.Regexp
	}{
		{"lead", regexp.MustCompile(`(?i)\b(team ?lead|tech ?lead|lead|head)\b|тимлид|техлид|руководитель|(^|[^а-яё])лид($|[^а-яё])|\bcto\b`)},
		{"senior", regexp.MustCompile(`(?i)\bsenior\b|сеньор|синьор|старший|ведущий`)},
		{"middle", regexp.MustCompile(`(?i)\bmiddle\b|мидл|миддл`)},
		{"junior", regexp.MustCompile(`(?i)\bjunior\b|джун|младший|стаж[её]р|\bintern\b`)},
	}
)

// guessFacts fills the format and level that the title and location spell out
// in so many words. It is what a vacancy gets when no model reads it.
func guessFacts(title, location string, f types.VacancyFacts) types.VacancyFacts {
	if f.Format == "" {
		switch {
		case hybridWords.MatchString(location) || hybridWords.MatchString(title):
			f.Format = "hybrid"
		case remoteWords.MatchString(location) || remoteWords.MatchString(title):
			f.Format = "remote"
		}
	}
	if f.Grade == "" {
		for _, g := range gradeTitles {
			if g.re.MatchString(title) {
				f.Grade = g.grade
				break
			}
		}
	}
	return f
}

// factColumns are the facts as the table stores them: NULL for "not stated".
func factColumns(f types.VacancyFacts) (from, to *int, currency, format, grade *string, skills []string) {
	if f.SalaryFrom > 0 {
		from = &f.SalaryFrom
	}
	if f.SalaryTo > 0 {
		to = &f.SalaryTo
	}
	if f.Currency != "" {
		currency = &f.Currency
	}
	if f.Format != "" {
		format = &f.Format
	}
	if f.Grade != "" {
		grade = &f.Grade
	}
	skills = f.Skills
	if skills == nil {
		skills = []string{}
	}
	return
}

func setFacts(s *setter, f types.VacancyFacts) {
	from, to, currency, format, grade, skills := factColumns(f)
	s.set("salaryFrom", from)
	s.set("salaryTo", to)
	s.set("currency", currency)
	s.set("format", format)
	s.set("grade", grade)
	s.set("skills", skills)
}

// Pay is compared across currencies at a fixed rate: the filter needs "about
// this much", not an exchange. FX_RUB overrides it: "USD:80,EUR:92,USDT:80".
var fxRub = sync.OnceValue(func() map[string]float64 {
	rates := map[string]float64{"RUB": 1, "USD": 80, "EUR": 92, "USDT": 80}
	for _, pair := range strings.Split(os.Getenv("FX_RUB"), ",") {
		code, rate, ok := strings.Cut(strings.TrimSpace(pair), ":")
		if n, err := strconv.ParseFloat(rate, 64); ok && err == nil && n > 0 {
			if _, known := rates[strings.ToUpper(code)]; known {
				rates[strings.ToUpper(code)] = n
			}
		}
	}
	return rates
})

// salaryRubSQL is the most a vacancy pays per month, in roubles.
func salaryRubSQL() string {
	r := fxRub()
	f := func(x float64) string { return strconv.FormatFloat(x, 'f', -1, 64) }
	return `(COALESCE(v."salaryTo", v."salaryFrom") * CASE v."currency" WHEN 'USD' THEN ` + f(r["USD"]) +
		` WHEN 'EUR' THEN ` + f(r["EUR"]) + ` WHEN 'USDT' THEN ` + f(r["USDT"]) + ` ELSE 1 END)`
}

const noSalarySQL = `(v."salaryFrom" IS NULL AND v."salaryTo" IS NULL)`

var tagging sync.Mutex

// tagVacancies fills in the facts of vacancies nobody has tagged yet: the ones
// posted before the fields existed and the ones written by hand with the
// fields left empty. Fields somebody filled in are never overwritten. One
// cheap request per vacancy, once; without AI the wording of the title and
// location is all it goes on, and the vacancy stays untagged for later.
func (a *App) tagVacancies(ctx context.Context) {
	if !tagging.TryLock() {
		return
	}
	defer tagging.Unlock()
	type row struct {
		id, title, description, location string
		facts                            types.VacancyFacts
	}
	rows, err := a.db.Query(ctx, `SELECT v."id", v."title", v."description", v."location",
		COALESCE(v."salaryFrom", 0), COALESCE(v."salaryTo", 0), COALESCE(v."currency", ''), COALESCE(v."format", ''), COALESCE(v."grade", ''), v."skills"
		FROM "Vacancy" v WHERE v."taggedAt" IS NULL ORDER BY v."createdAt" DESC LIMIT 200`)
	if err != nil {
		slog.Warn("vacancy tagging: query failed", "err", err)
		return
	}
	todo := []row{}
	for rows.Next() {
		var r row
		if err := rows.Scan(&r.id, &r.title, &r.description, &r.location, &r.facts.SalaryFrom, &r.facts.SalaryTo,
			&r.facts.Currency, &r.facts.Format, &r.facts.Grade, &r.facts.Skills); err != nil {
			rows.Close()
			slog.Warn("vacancy tagging: scan failed", "err", err)
			return
		}
		todo = append(todo, r)
	}
	rows.Close()
	tagged := 0
	for _, r := range todo {
		if ctx.Err() != nil {
			return
		}
		facts := r.facts
		var taggedAt *time.Time
		if a.ai != nil {
			turn, cancel := context.WithTimeout(ctx, 40*time.Second)
			read, err := a.ai.TagVacancy(turn, r.title, r.location, r.description)
			cancel()
			if err != nil {
				slog.Warn("vacancy tagging: model failed", "vacancy", r.id, "err", err)
				continue
			}
			if read != nil {
				if facts.SalaryFrom == 0 && facts.SalaryTo == 0 {
					facts.SalaryFrom, facts.SalaryTo, facts.Currency = read.SalaryFrom, read.SalaryTo, read.Currency
				}
				if facts.Format == "" {
					facts.Format = read.Format
				}
				if facts.Grade == "" {
					facts.Grade = read.Grade
				}
				if len(facts.Skills) == 0 {
					facts.Skills = read.Skills
				}
			}
			t := now()
			taggedAt = &t
		}
		facts = guessFacts(r.title, r.location, facts).Clean()
		s := &setter{}
		setFacts(s, facts)
		s.set("taggedAt", taggedAt)
		s.args = append(s.args, r.id)
		if _, err := a.db.Exec(ctx, `UPDATE "Vacancy" SET `+strings.Join(s.cols, ", ")+` WHERE "id" = $`+strconv.Itoa(len(s.args)), s.args...); err != nil {
			slog.Warn("vacancy tagging: update failed", "vacancy", r.id, "err", err)
			continue
		}
		tagged++
	}
	if tagged > 0 {
		slog.Info("vacancies tagged", "count", tagged, "ai", a.ai != nil)
	}
}
