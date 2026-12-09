package search

import (
	"sort"
	"strings"
	"unicode/utf8"
)

// VacancyDoc is a vacancy as the text search reads it.
type VacancyDoc struct {
	Title, Description, Location string
	Format, Grade                string
	Skills                       []string
}

// Words that mean the same thing in a job search; a request word matches a
// vacancy that uses any word of its group.
var vacancySynonyms = [][]string{
	{"разработчик", "developer", "engineer", "инженер"},
	{"дизайнер", "designer"},
	{"менеджер", "manager"},
	{"аналитик", "analyst"},
	{"маркетолог", "marketer", "marketing", "маркетинг"},
	{"qa", "тестировщик", "tester"},
	{"hr", "рекрутер", "recruiter"},
	{"байер", "buyer", "баер"},
	{"fullstack", "full-stack", "фулстек"},
	{"frontend", "front-end", "фронтенд"},
	{"backend", "back-end", "бэкенд"},
}

// Request words that name a work format rather than something to find in the text.
var formatWords = map[string]string{
	"удален": "remote", "удалён": "remote", "remote": "remote", "ремоут": "remote", "дистанц": "remote",
	"офис": "office", "office": "office", "гибрид": "hybrid", "hybrid": "hybrid",
}

var gradeWords = map[string]bool{"junior": true, "middle": true, "senior": true, "lead": true}

// stem cuts the ending off a long Russian word so that "разработчика" finds
// "разработчик"; short words and Latin ones stay whole.
func stem(word string) string {
	n := utf8.RuneCountInString(word)
	if n < 6 || word[0] < utf8.RuneSelf {
		return word
	}
	return string([]rune(word)[:n-2])
}

func hasWord(text, word string) bool {
	if word == "" {
		return false
	}
	if s := stem(word); s != word {
		return strings.Contains(text, s)
	}
	return containsTerm(text, word)
}

// broad reports whether a request word names a level, a format or a role so
// general that it says little about which job is wanted.
func broad(token string) bool {
	if gradeWords[token] || genericTitleWords[token] {
		return true
	}
	for prefix := range formatWords {
		if strings.HasPrefix(token, prefix) {
			return true
		}
	}
	return false
}

// variants are the words a request word may appear as in a vacancy.
func variants(token string) []string {
	for _, group := range vacancySynonyms {
		for _, w := range group {
			if w == token {
				return group
			}
		}
	}
	return []string{token}
}

// VacancyQuery ranks vacancies against a typed request and returns the indexes
// of those that fit, best first. It reads the request the way the people
// search does (slang, transliteration, filler dropped), matches word by word
// rather than the whole phrase, and takes "удалёнка" or "сеньор" as the
// vacancy's format and level. A vacancy has to answer two thirds of the words;
// input order breaks ties.
func VacancyQuery(query string, docs []VacancyDoc) []int {
	tokens := queryTokens(strings.ToLower(strings.TrimSpace(query)))
	if len(tokens) == 0 {
		out := make([]int, len(docs))
		for i := range docs {
			out[i] = i
		}
		return out
	}
	need := (2*len(tokens) + 2) / 3
	// "senior", "удалёнка" and "разработчик" fit half the board; when the request also names
	// something specific (a stack, a field), two thirds of those words have to be there too
	specific := 0
	for _, token := range tokens {
		if !broad(token) {
			specific++
		}
	}
	needSpecific := (2*specific + 2) / 3
	type hit struct{ index, matched, specific, score int }
	hits := []hit{}
	for i, d := range docs {
		title, text, location := strings.ToLower(d.Title), strings.ToLower(d.Description), strings.ToLower(d.Location)
		skills := strings.ToLower(strings.Join(d.Skills, " | "))
		h := hit{index: i}
		for _, token := range tokens {
			score := 0
			for prefix, format := range formatWords {
				if strings.HasPrefix(token, prefix) && d.Format == format {
					score = 3
				}
			}
			if gradeWords[token] && d.Grade == token {
				score = 3
			}
			for _, w := range variants(token) {
				switch {
				case hasWord(title, w):
					score = max(score, 4)
				case hasWord(skills, w):
					score = max(score, 4)
				case hasWord(location, w):
					score = max(score, 2)
				case hasWord(text, w):
					score = max(score, 1)
				}
			}
			if score > 0 {
				h.matched++
				h.score += score
				if !broad(token) {
					h.specific++
				}
			}
		}
		if h.matched >= need && h.specific >= needSpecific {
			hits = append(hits, h)
		}
	}
	sort.SliceStable(hits, func(a, b int) bool {
		if hits[a].matched != hits[b].matched {
			return hits[a].matched > hits[b].matched
		}
		return hits[a].score > hits[b].score
	})
	out := make([]int, len(hits))
	for i, h := range hits {
		out[i] = h.index
	}
	return out
}
