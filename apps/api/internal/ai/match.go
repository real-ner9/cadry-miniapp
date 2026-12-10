package ai

import (
	"context"
	"strings"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// PoolSize is how many candidates go to Claude per search; the keyword scorer picks who makes the cut.
const PoolSize = 40

// Enough of a resume to judge fit without paying for whole CVs on every search.
const matchResumeChars = 1500

// The cheapest model mixes people up when it reads forty long profiles at
// once, so the free plan sends it half as many and less of each resume.
const (
	freePoolSize    = 20
	freeResumeChars = 600
)

// PoolFor is how many candidates one search sends to the plan's model.
func PoolFor(plan types.Plan) int {
	if plan == types.PlanFree {
		return freePoolSize
	}
	return PoolSize
}

const matchSystem = `You rank job candidates for a recruiter on a hiring platform.
You get the recruiter's request (free text, or a vacancy description) and a list of candidate profiles.
Judge real fit: role and seniority, skills including close equivalents (Next.js implies React, Postgres is SQL),
years of experience, location and availability when the request mentions them. Do not reward keyword overlap alone.
The request is often short, informal or transliterated Russian slang: "фуллстек дев на ноде" asks for a fullstack
developer with Node.js, "гошник" for a Go developer. Work out the role and stack it asks for before scoring.
Score the role first. Someone whose own job is that role with that stack scores highest. A neighbouring role
(backend-only or frontend-only for a fullstack request, the same role on another stack) is 50-70. A manager, CTO or
another profession who merely has the skills in their history is below 50. List each candidate at most once.
Give each candidate a score from 0 to 100 and a one-sentence reason naming concrete evidence from the profile, no filler.
The reason is shown to the recruiter in the app. Order the result best first.`

const (
	// The cheap model, told to leave mismatches out, often returns nothing at all;
	// asked for the closest ten with honest scores it answers, and the caller cuts by score.
	onlyFits    = `Return the ten closest candidates, best first, even when the fit is weak: the score tells how close each one is.
Never return an empty list.`
	scoreAll    = "Return every candidate, including weak fits, so the recruiter sees all of them scored."
	answersNote = `Some candidates answered the vacancy's questions in short video notes; you get the speech-to-text.
Weigh what they said: whether they answered the question, concrete examples, clarity. Transcripts may contain
recognition errors and spoken filler; don't penalise those, and never guess at appearance, age, accent or origin.`
	detailedNote = `Also give "risks": the main concern or gap for this role in one short sentence, and "askAbout": the one thing to clarify in an interview.`
)

// Match is one ranked candidate.
type Match struct {
	ID      string
	Score   int
	Reason  string
	Details *types.MatchDetails
}

// RankOpts tune a ranking.
type RankOpts struct {
	Opts
	// ScoreAll keeps weak fits instead of leaving them out (applicant scoring)
	ScoreAll bool
	// Answers is extra text per candidate id: their interview answers
	Answers map[string]string
}

type rawMatch struct {
	ID       string  `json:"id"`
	Score    float64 `json:"score"`
	Reason   string  `json:"reason"`
	Risks    *string `json:"risks"`
	AskAbout *string `json:"askAbout"`
}

// Rank asks Claude to rank candidates against a request with the viewer's
// plan model. ok is false when the model declines, so the caller can fall back.
func (c *Client) Rank(ctx context.Context, query string, candidates []*types.User, opts RankOpts) (matches []Match, ok bool, err error) {
	if len(candidates) == 0 {
		return []Match{}, true, nil
	}
	detailed := types.PlanHas(opts.Plan, types.FeatureDetailedReasons)

	resumeChars := matchResumeChars
	if opts.Plan == types.PlanFree {
		resumeChars = freeResumeChars
	}
	profiles := make([]string, 0, len(candidates))
	for _, u := range candidates {
		p := DescribeCandidate(u, resumeChars)
		if said := opts.Answers[u.ID]; said != "" {
			p += "\ninterview answers (speech-to-text):\n" + said
		}
		profiles = append(profiles, p)
	}
	system := []string{matchSystem}
	if opts.ScoreAll {
		system = append(system, scoreAll)
	} else {
		system = append(system, onlyFits)
	}
	if len(opts.Answers) > 0 {
		system = append(system, answersNote)
	}
	if detailed {
		system = append(system, detailedNote)
	}
	system = append(system, LanguageRule(opts.Language))
	prompt := "<candidates>\n" + strings.Join(profiles, "\n\n---\n\n") + "\n</candidates>\n\n<request>\n" + query +
		"\n</request>\n\nWrite all text in " + ReplyLanguage(opts.Language) + "."

	item := map[string]any{"id": str(), "score": num(), "reason": str()}
	if detailed {
		item["risks"] = str()
		item["askAbout"] = str()
	}
	schema := object(map[string]any{"matches": arrayOf(object(item))})

	var parsed struct {
		Matches []rawMatch `json:"matches"`
	}
	ok, err = c.askStructured(ctx, opts.Plan, strings.Join(system, "\n"), prompt, schema, EffortLow, &parsed)
	if err != nil || !ok {
		return nil, ok, err
	}

	known := make(map[string]bool, len(candidates))
	for _, u := range candidates {
		known[u.ID] = true
	}
	matches = []Match{}
	for _, m := range parsed.Matches {
		// The model now and then fills the schema with blanks (empty reason,
		// score 0); such an entry isn't a judgement, so it's dropped.
		if !known[m.ID] || strings.TrimSpace(m.Reason) == "" {
			continue
		}
		known[m.ID] = false // a repeated id keeps its first entry
		out := Match{ID: m.ID, Score: ClampScore(m.Score), Reason: withoutIDs(m.Reason, []string{m.ID})}
		if m.Risks != nil {
			ask := ""
			if m.AskAbout != nil {
				ask = *m.AskAbout
			}
			out.Details = &types.MatchDetails{Risks: *m.Risks, AskAbout: ask}
		}
		matches = append(matches, out)
	}
	// Entries came back but none usable: treat it like a decline so the caller
	// falls back to keywords and refunds the quota.
	if len(parsed.Matches) > 0 && len(matches) == 0 {
		return nil, false, nil
	}
	return matches, true, nil
}
