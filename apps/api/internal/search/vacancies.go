package search

import (
	"sort"
	"strings"
	"unicode"
)

// VacancyText is what a vacancy is matched on.
type VacancyText struct{ Title, Description string }

// VacancyMatch is a vacancy that fits a person: its index in the input and the skills it names.
type VacancyMatch struct {
	Index   int
	Score   int
	Matched []string
}

// Words every title has; matching on them would make everything a fit.
var genericTitleWords = map[string]bool{
	"senior": true, "junior": true, "middle": true, "lead": true, "head": true, "team": true, "chief": true,
	"developer": true, "engineer": true, "manager": true, "specialist": true,
	"разработчик": true, "инженер": true, "менеджер": true, "специалист": true, "руководитель": true,
	"старший": true, "младший": true, "ведущий": true, "and": true, "the": true, "для": true,
}

// Vacancies picks the vacancies that mention a person's skills or the words of
// their title, best first; input order breaks ties. A skill in the vacancy
// title counts for more than one in the description.
func Vacancies(skills []string, title string, vacancies []VacancyText) []VacancyMatch {
	titleWords := []string{}
	for _, w := range strings.FieldsFunc(strings.ToLower(title), func(r rune) bool {
		return !unicode.IsLetter(r) && !unicode.IsDigit(r) && !strings.ContainsRune("+#.", r)
	}) {
		if w = strings.Trim(w, "."); len([]rune(w)) >= 3 && !genericTitleWords[w] {
			titleWords = append(titleWords, w)
		}
	}
	out := []VacancyMatch{}
	for i, v := range vacancies {
		vt, vd := strings.ToLower(v.Title), strings.ToLower(v.Description)
		m := VacancyMatch{Index: i, Matched: []string{}}
		for _, s := range skills {
			term := strings.ToLower(strings.TrimSpace(s))
			if term == "" {
				continue
			}
			switch {
			case containsTerm(vt, term):
				m.Score += 3
			case containsTerm(vd, term):
				m.Score++
			default:
				continue
			}
			m.Matched = append(m.Matched, strings.TrimSpace(s))
		}
		for _, w := range titleWords {
			if containsTerm(vt, w) {
				m.Score += 2
			}
		}
		if m.Score > 0 {
			out = append(out, m)
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Score > out[j].Score })
	return out
}

// containsTerm reports whether term stands in text as a whole word, so "Go"
// does not match "Google" and "Java" does not match "JavaScript".
func containsTerm(text, term string) bool {
	for from := 0; ; {
		i := strings.Index(text[from:], term)
		if i < 0 {
			return false
		}
		start, end := from+i, from+i+len(term)
		before, after := ' ', ' '
		if start > 0 {
			before = lastRune(text[:start])
		}
		if end < len(text) {
			after = []rune(text[end:])[0]
		}
		if !isWordRune(before) && !isWordRune(after) {
			return true
		}
		from = end
	}
}

func isWordRune(r rune) bool { return unicode.IsLetter(r) || unicode.IsDigit(r) }

func lastRune(s string) rune {
	r := []rune(s)
	return r[len(r)-1]
}
