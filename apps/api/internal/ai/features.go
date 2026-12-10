package ai

import (
	"context"
	"sort"
	"strings"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// Long resumes are rare; this only guards the prompt against a pathological PDF.
const (
	fullResumeChars    = 20000
	compareResumeChars = 4000
)

func strings_() map[string]any { return arrayOf(str()) }

// AnalyzeCandidate is the Max recruiter-grade read of one candidate, optionally against a role.
func (c *Client) AnalyzeCandidate(ctx context.Context, candidate *types.User, role string, opts Opts) (*types.CandidateAnalysis, error) {
	fitFor := "as a hire for their stated title and seniority"
	if role != "" {
		fitFor = "for the role"
	}
	system := `You are a senior technical recruiter writing a candidate assessment for a hiring manager.
Base every point on the profile and resume; never invent facts. Be direct and specific.
- summary: two or three sentences on who this person is professionally.
- fitScore: 0-100 fit ` + fitFor + `.
- strengths, risks: three to five short points each.
- inconsistencies: places where the stated title, years of experience, skills and resume disagree (empty if none).
- interviewQuestions: five questions that probe the risks and verify the claims, specific to this person.
- verdict: one sentence recommendation.`
	parts := []string{"<candidate>\n" + DescribeCandidate(candidate, fullResumeChars) + "\n</candidate>"}
	if role != "" {
		parts = append(parts, "<role>\n"+role+"\n</role>")
	}
	parts = append(parts, "Write all text in "+ReplyLanguage(opts.Language)+".")

	schema := object(map[string]any{
		"summary": str(), "fitScore": num(), "strengths": strings_(), "risks": strings_(),
		"inconsistencies": strings_(), "interviewQuestions": strings_(), "verdict": str(),
	})
	var raw struct {
		Summary            string   `json:"summary"`
		FitScore           float64  `json:"fitScore"`
		Strengths          []string `json:"strengths"`
		Risks              []string `json:"risks"`
		Inconsistencies    []string `json:"inconsistencies"`
		InterviewQuestions []string `json:"interviewQuestions"`
		Verdict            string   `json:"verdict"`
	}
	ok, err := c.askStructured(ctx, opts.Plan, system, strings.Join(parts, "\n\n"), schema, EffortMedium, &raw)
	if err != nil || !ok {
		return nil, err
	}
	return &types.CandidateAnalysis{
		Summary: raw.Summary, FitScore: ClampScore(raw.FitScore), Strengths: nonNil(raw.Strengths), Risks: nonNil(raw.Risks),
		Inconsistencies: nonNil(raw.Inconsistencies), InterviewQuestions: nonNil(raw.InterviewQuestions), Verdict: raw.Verdict,
	}, nil
}

// CompareCandidates is the Max side-by-side comparison of 2-4 candidates with a pick.
func (c *Client) CompareCandidates(ctx context.Context, candidates []*types.User, role string, opts Opts) (*types.CompareResult, error) {
	system := `You compare shortlisted candidates for a hiring manager and recommend whom to move forward.
Rank every candidate (1 = best). For each, a two-sentence summary of how they stack up against the others:
what they bring and what they lack. Then a recommendation of two or three sentences naming who to pick and why.
Base everything on the profiles; never invent facts.
The ids are for the userId field only: in the summaries and the recommendation call people by name, never by id.`
	profiles := make([]string, 0, len(candidates))
	for _, u := range candidates {
		profiles = append(profiles, DescribeCandidate(u, compareResumeChars))
	}
	roleText := "There is no specific role: compare them as hires for their shared field."
	if role != "" {
		roleText = "<role>\n" + role + "\n</role>"
	}
	prompt := strings.Join([]string{
		"<candidates>\n" + strings.Join(profiles, "\n\n---\n\n") + "\n</candidates>",
		roleText,
		"Use the candidate ids exactly as given. Write all text in " + ReplyLanguage(opts.Language) + ".",
	}, "\n\n")

	schema := object(map[string]any{
		"ranking":        arrayOf(object(map[string]any{"userId": str(), "rank": num(), "summary": str()})),
		"recommendation": str(),
	})
	var raw struct {
		Ranking []struct {
			UserID  string  `json:"userId"`
			Rank    float64 `json:"rank"`
			Summary string  `json:"summary"`
		} `json:"ranking"`
		Recommendation string `json:"recommendation"`
	}
	ok, err := c.askStructured(ctx, opts.Plan, system, prompt, schema, EffortMedium, &raw)
	if err != nil || !ok {
		return nil, err
	}
	known := map[string]bool{}
	for _, u := range candidates {
		known[u.ID] = true
	}
	ids := make([]string, 0, len(candidates))
	for _, u := range candidates {
		ids = append(ids, u.ID)
	}
	out := &types.CompareResult{Ranking: []types.CompareRank{}, Recommendation: withoutIDs(raw.Recommendation, ids)}
	for _, r := range raw.Ranking {
		if known[r.UserID] {
			out.Ranking = append(out.Ranking, types.CompareRank{UserID: r.UserID, Rank: int(r.Rank), Summary: withoutIDs(r.Summary, ids)})
		}
	}
	sort.SliceStable(out.Ranking, func(i, j int) bool { return out.Ranking[i].Rank < out.Ranking[j].Rank })
	return out, nil
}

// DraftVacancy writes a whole vacancy from whatever the recruiter gave: a few
// words, a rough brief or a job description pasted from elsewhere.
func (c *Client) DraftVacancy(ctx context.Context, brief string, opts Opts) (*types.VacancyDraft, error) {
	system := `You write job vacancy posts for a Telegram hiring app. The input is whatever the recruiter typed:
a few words, a rough brief, or a ready job description pasted from another site. Produce a complete post from it.
- title: the role, at most 80 characters, no emoji.
- description: plain text, no markdown headings or asterisks. Short intro, then sections for tasks,
  requirements, nice to have and conditions, each a heading line in the reply language followed by lines
  starting with "• ". In Russian the headings are exactly "Задачи", "Требования", "Будет плюсом", "Условия";
  in English "Responsibilities", "Requirements", "Nice to have", "Conditions". At most 2500 characters. Keep every fact the input gives (salary, stack, schedule, company).
  When the input is only a few words, fill tasks and requirements with what is standard for that role and
  level, and leave out conditions: never invent salary, company names, benefits or numbers.
- type: employment type; fulltime when the input does not say.
- location: city or "Remote" as the input says, empty string when not mentioned.
- questions: exactly three questions the applicant answers with a short video, under a minute each. Specific to
  this role, about real experience and how they work, answerable without preparation, at most 120 characters each.
  Nothing about age, family, health, origin or other personal matters.`
	prompt := "<brief>\n" + brief + "\n</brief>\n\nWrite in " + ReplyLanguage(opts.Language) + "."
	schema := object(map[string]any{
		"title": str(), "description": str(),
		"type":     map[string]any{"type": "string", "enum": []string{"fulltime", "parttime", "contract", "freelance"}},
		"location": str(), "questions": strings_(),
	})
	var raw types.VacancyDraft
	ok, err := c.askStructured(ctx, opts.Plan, system, prompt, schema, EffortMedium, &raw)
	if err != nil || !ok {
		return nil, err
	}
	raw.Title = utf16Prefix(raw.Title, 120)
	raw.Description = utf16Prefix(raw.Description, 5000)
	raw.Location = utf16Prefix(raw.Location, 80)
	questions := []string{}
	for _, q := range raw.Questions {
		if q = strings.TrimSpace(q); q != "" && len(questions) < types.MaxVacancyQuestions {
			questions = append(questions, utf16Prefix(q, types.MaxQuestionLength))
		}
	}
	raw.Questions = questions
	return &raw, nil
}

// ReviewProfile tells a candidate how recruiters will see their profile and what to fix.
func (c *Client) ReviewProfile(ctx context.Context, user *types.User, opts Opts) (*types.ProfileReview, error) {
	system := `You review a job seeker's profile on a hiring app where recruiters find people through AI search.
Recruiters see the title, skills, experience, location, bio and resume.
- score: 0-100 for how complete and convincing the profile is to a recruiter.
- summary: one or two sentences on how the profile comes across.
- strengths: two to four points.
- improvements: three to five concrete, actionable fixes in priority order (which field, what to write),
  e.g. a vague title, missing skills that the resume shows, an empty bio, experience that disagrees with the resume.
Address the person directly. Never invent experience they do not have.`
	prompt := "<profile>\n" + DescribeCandidate(user, fullResumeChars) + "\n</profile>\n\nWrite in " + ReplyLanguage(opts.Language) + "."
	schema := object(map[string]any{"score": num(), "summary": str(), "strengths": strings_(), "improvements": strings_()})
	var raw struct {
		Score        float64  `json:"score"`
		Summary      string   `json:"summary"`
		Strengths    []string `json:"strengths"`
		Improvements []string `json:"improvements"`
	}
	ok, err := c.askStructured(ctx, opts.Plan, system, prompt, schema, EffortLow, &raw)
	if err != nil || !ok {
		return nil, err
	}
	return &types.ProfileReview{Score: ClampScore(raw.Score), Summary: raw.Summary, Strengths: nonNil(raw.Strengths), Improvements: nonNil(raw.Improvements)}, nil
}

func nonNil(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

// ExtractProfile reads the profile form's fields out of a resume. It always
// uses the cheapest model: this is copying facts, not judging anyone.
func (c *Client) ExtractProfile(ctx context.Context, resumeText string) (*types.ResumeProfile, error) {
	system := `You fill in a job seeker's profile form from their resume. Copy facts, never invent them.
- name: the person's full name as written.
- title: their current or most recent job title, short (e.g. "Senior Go Developer"), without the company.
- location: city and country as stated; "" when the resume doesn't say.
- experience: total years of professional experience as a whole number, counted from the work history; 0 when unclear.
- skills: up to 12 concrete skills, tools and technologies the resume names, most important first, each 1-3 words.
- bio: two or three sentences in the first person about what they do and their strongest results, using numbers from the resume. No greetings, no adjectives about themselves.
Write title, skills and bio in the language of the resume. Use "" for anything the resume does not state.`
	prompt := "<resume>\n" + strings.TrimSpace(resumeText) + "\n</resume>"
	schema := object(map[string]any{"name": str(), "title": str(), "location": str(), "experience": num(), "skills": strings_(), "bio": str()})
	var raw struct {
		Name       string   `json:"name"`
		Title      string   `json:"title"`
		Location   string   `json:"location"`
		Experience float64  `json:"experience"`
		Skills     []string `json:"skills"`
		Bio        string   `json:"bio"`
	}
	ok, err := c.askStructured(ctx, types.PlanFree, system, prompt, schema, EffortLow, &raw)
	if err != nil || !ok {
		return nil, err
	}
	years := ClampScore(raw.Experience)
	if years > 50 {
		years = 50
	}
	skills := []string{}
	for _, s := range raw.Skills {
		if s = strings.TrimSpace(s); s != "" && len(skills) < 12 {
			skills = append(skills, s)
		}
	}
	return &types.ResumeProfile{
		Name: strings.TrimSpace(raw.Name), Title: strings.TrimSpace(raw.Title), Location: strings.TrimSpace(raw.Location),
		Experience: years, Skills: skills, Bio: strings.TrimSpace(raw.Bio),
	}, nil
}

// VacancyBrief is a vacancy as the model sees it when picking jobs for a person.
type VacancyBrief struct{ Title, Type, Location, Description string }

// VacancyFit is how well the vacancy at Index of the input suits the person, 0-100.
type VacancyFit struct{ Index, Fit int }

const (
	fitResumeChars      = 1500
	fitDescriptionChars = 400
	// Below this a vacancy is not "for you"; it stays in the ordinary list.
	minVacancyFit = 50
)

// FitVacancies picks the vacancies that suit a job seeker, best first. It
// always uses the cheapest model: one short request per person, and the
// judgement is coarse (same job, a neighbouring one, or a different one).
// nil means the model gave no usable answer.
func (c *Client) FitVacancies(ctx context.Context, user *types.User, vacancies []VacancyBrief) ([]VacancyFit, error) {
	if len(vacancies) == 0 {
		return []VacancyFit{}, nil
	}
	system := `You pick job vacancies for a job seeker on a hiring app. Judge each vacancy by the job itself:
would this person do that work, given their profession, level and stack?
- 85-100: the same profession and core stack.
- 60-84: the same profession with a neighbouring stack or level (a Go backend developer and a Node.js backend vacancy).
- below 50: another profession, even when the text names their tools. A recruiter, manager or salesperson
  vacancy that mentions Go is not a job for a Go developer.
Return every vacancy that scores 50 or more with its number and score; leave the others out.`
	lines := make([]string, 0, len(vacancies))
	for i, v := range vacancies {
		line := itoa(i+1) + ". " + v.Title + " [" + v.Type
		if v.Location != "" {
			line += ", " + v.Location
		}
		lines = append(lines, line+"] "+utf16Prefix(strings.TrimSpace(whitespace.ReplaceAllString(v.Description, " ")), fitDescriptionChars))
	}
	prompt := "<person>\n" + DescribeCandidate(user, fitResumeChars) + "\n</person>\n\n<vacancies>\n" + strings.Join(lines, "\n") + "\n</vacancies>"
	schema := object(map[string]any{"fits": arrayOf(object(map[string]any{"n": num(), "fit": num()}))})
	var raw struct {
		Fits []struct {
			N   float64 `json:"n"`
			Fit float64 `json:"fit"`
		} `json:"fits"`
	}
	ok, err := c.askStructured(ctx, types.PlanFree, system, prompt, schema, EffortLow, &raw)
	if err != nil || !ok {
		return nil, err
	}
	out := []VacancyFit{}
	seen := map[int]bool{}
	for _, f := range raw.Fits {
		i, fit := int(f.N)-1, ClampScore(f.Fit)
		if i < 0 || i >= len(vacancies) || seen[i] || fit < minVacancyFit {
			continue
		}
		seen[i] = true
		out = append(out, VacancyFit{Index: i, Fit: fit})
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Fit > out[j].Fit })
	return out, nil
}
