// Package search is the keyword scorer: it ranks people for searches without
// AI, picks who reaches Claude when there are too many, and scores applicants.
package search

import (
	"math"
	"math/rand/v2"
	"sort"
	"strings"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// Candidate is the shape the scorer needs.
type Candidate struct {
	ID           string
	Skills       []string
	Title        string
	Location     string
	Bio          string
	Experience   int
	Availability string
}

// Scored is a candidate with a 0-100 score.
type Scored struct {
	Index       int // position in the input slice, so callers can map back to their rows
	Candidate   Candidate
	Score       int
	MatchReason string
}

const seniorityWeight = 20

func seniorityAdjustment(q string, experience int) int {
	adj := 0
	if strings.Contains(q, "senior") {
		if experience >= 5 {
			adj += seniorityWeight
		} else if experience <= 2 {
			adj -= seniorityWeight
		}
	}
	if strings.Contains(q, "lead") {
		if experience >= 8 {
			adj += seniorityWeight
		} else if experience < 4 {
			adj -= seniorityWeight
		}
	}
	if strings.Contains(q, "junior") {
		if experience <= 3 {
			adj += seniorityWeight
		} else if experience >= 6 {
			adj -= seniorityWeight
		}
	}
	return adj
}

// Users scores candidates against a query and filters. An empty query returns
// everyone who passes the filters as "Featured Talent" (score 85-100).
func Users(users []Candidate, query string, filters *types.SearchFilters) []Scored {
	out := []Scored{}
	if strings.TrimSpace(query) == "" {
		for i, u := range users {
			if ApplyFilters(u, filters) {
				out = append(out, Scored{Index: i, Candidate: u, Score: rand.IntN(16) + 85, MatchReason: "Featured Talent"})
			}
		}
		sortByScore(out)
		return out
	}

	queryLower := strings.ToLower(query)
	tokens := strings.Fields(strings.ToLower(strings.TrimSpace(query)))

	for i, u := range users {
		total := 0
		var reasons, matchedSkills []string

		for _, skill := range u.Skills {
			sl := strings.ToLower(skill)
			exact, partial := false, false
			for _, t := range tokens {
				if t == sl {
					exact = true
					break
				}
				if strings.Contains(sl, t) {
					partial = true
				}
			}
			if exact {
				total += 25
				matchedSkills = append(matchedSkills, skill)
			} else if partial {
				total += 15
				matchedSkills = append(matchedSkills, skill)
			}
		}
		if len(matchedSkills) > 0 {
			reasons = append(reasons, "Skills: "+strings.Join(matchedSkills, ", "))
		}

		if n := countContained(tokens, strings.ToLower(u.Title)); n > 0 {
			total += n * 20
			reasons = append(reasons, "Title: "+u.Title)
		}
		if n := countContained(tokens, strings.ToLower(u.Location)); n > 0 {
			total += n * 15
			reasons = append(reasons, "Location: "+u.Location)
		}
		if n := countContained(tokens, strings.ToLower(u.Bio)); n > 0 {
			total += n * 5
		}

		// Seniority words are a strong signal: reward a matching experience band
		// and push clear mismatches down, so "senior react" doesn't rank a
		// 1-year "Junior React Developer" first because "react" is in the title.
		total += seniorityAdjustment(queryLower, u.Experience)

		maxPossible := len(tokens)*(25+20+15+5) + seniorityWeight
		score := 0
		if maxPossible > 0 {
			score = int(math.Min(100, jsRound(float64(total)/float64(maxPossible)*100)))
		}
		if score <= 0 || !ApplyFilters(u, filters) {
			continue
		}
		reason := "General match"
		if len(reasons) > 0 {
			reason = strings.Join(reasons, " | ")
		}
		out = append(out, Scored{Index: i, Candidate: u, Score: score, MatchReason: reason})
	}
	sortByScore(out)
	return out
}

func countContained(tokens []string, field string) int {
	n := 0
	for _, t := range tokens {
		if strings.Contains(field, t) {
			n++
		}
	}
	return n
}

// jsRound rounds like JavaScript's Math.round (halves go up).
func jsRound(x float64) float64 { return math.Floor(x + 0.5) }

func sortByScore(s []Scored) {
	sort.SliceStable(s, func(i, j int) bool { return s[i].Score > s[j].Score })
}

// ApplyFilters reports whether a candidate passes the search filters.
func ApplyFilters(u Candidate, f *types.SearchFilters) bool {
	if f == nil {
		return true
	}
	if len(f.Skills) > 0 {
		for _, want := range f.Skills {
			w := strings.ToLower(want)
			found := false
			for _, s := range u.Skills {
				if strings.Contains(strings.ToLower(s), w) {
					found = true
					break
				}
			}
			if !found {
				return false
			}
		}
	}
	if f.Location != "" && !strings.Contains(strings.ToLower(u.Location), strings.ToLower(f.Location)) {
		return false
	}
	if f.ExperienceMin != nil && float64(u.Experience) < *f.ExperienceMin {
		return false
	}
	if f.ExperienceMax != nil && float64(u.Experience) > *f.ExperienceMax {
		return false
	}
	if len(f.Availability) > 0 {
		ok := false
		for _, a := range f.Availability {
			if a == u.Availability {
				ok = true
				break
			}
		}
		if !ok {
			return false
		}
	}
	return true
}
