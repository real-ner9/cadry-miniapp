package types

import (
	"encoding/json"
	"time"
)

// Opt is a JSON field that can be absent, null or a value. Absent fields need
// the `omitzero` tag; the TypeScript types use `field?: T | null` for these.
type Opt[T any] struct {
	set   bool
	value *T
}

// Some sets a value.
func Some[T any](v T) Opt[T] { return Opt[T]{set: true, value: &v} }

// Null sets an explicit null.
func Null[T any]() Opt[T] { return Opt[T]{set: true} }

// OptPtr is null for nil and the value otherwise.
func OptPtr[T any](v *T) Opt[T] { return Opt[T]{set: true, value: v} }

func (o Opt[T]) IsZero() bool { return !o.set }

func (o Opt[T]) MarshalJSON() ([]byte, error) {
	if o.value == nil {
		return []byte("null"), nil
	}
	return json.Marshal(*o.value)
}

// ISO formats a time like JavaScript's toISOString.
func ISO(t time.Time) string { return t.UTC().Format("2006-01-02T15:04:05.000Z") }

// ISOPtr is nil for nil.
func ISOPtr(t *time.Time) *string {
	if t == nil {
		return nil
	}
	s := ISO(*t)
	return &s
}

// Response is every API answer: { success, data?, error?, code? }.
type Response struct {
	Success bool   `json:"success"`
	Data    any    `json:"data,omitempty"`
	Error   string `json:"error,omitempty"`
	Code    string `json:"code,omitempty"`
}

// StageRef is the viewer's shortlist entry for a user.
type StageRef struct {
	Stage string `json:"stage"`
}

// User is the full profile (packages/types User).
type User struct {
	ID                string        `json:"id"`
	TelegramID        string        `json:"telegramId"`
	TgUsername        *string       `json:"tgUsername"`
	TgFirstName       string        `json:"tgFirstName"`
	TgLastName        *string       `json:"tgLastName"`
	TgPhotoURL        *string       `json:"tgPhotoUrl"`
	Language          string        `json:"language"`
	Onboarded         bool          `json:"onboarded"`
	VerifiedAt        *string       `json:"verifiedAt"`
	VideoNoteURL      *string       `json:"videoNoteUrl"`
	VideoNoteThumbURL *string       `json:"videoNoteThumbUrl"`
	VideoNoteDuration *int          `json:"videoNoteDuration"`
	Name              *string       `json:"name"`
	Email             Opt[string]   `json:"email,omitzero"`
	ConsentVersion    Opt[string]   `json:"consentVersion,omitzero"`
	// Set, and only for the owner, when the account runs the service (ADMIN_TELEGRAM_IDS)
	IsAdmin bool `json:"isAdmin,omitzero"`
	Title             string        `json:"title"`
	Bio               string        `json:"bio"`
	Location          string        `json:"location"`
	Skills            []string      `json:"skills"`
	Experience        int           `json:"experience"`
	Availability      string        `json:"availability"`
	ThumbnailURL      *string       `json:"thumbnailUrl"`
	ResumeURL         *string       `json:"resumeUrl"`
	ResumeText        *string       `json:"resumeText"`
	CreatedAt         string        `json:"createdAt"`
	UpdatedAt         string        `json:"updatedAt"`
	Shortlist         Opt[StageRef] `json:"shortlist,omitzero"`
	// Contact is where the viewer stands with this person; absent on the viewer's own profile and for guests
	Contact Opt[ContactRef] `json:"contact,omitzero"`
}

// Contact statuses as one side sees them.
const (
	ContactNone     = "none"     // nothing yet: a request can be sent
	ContactSent     = "sent"     // the viewer asked and waits (a declined request looks the same)
	ContactIncoming = "incoming" // they asked the viewer
	ContactOpen     = "open"     // accepted: usernames are visible to each other
)

// ContactRef is the viewer's contact state with a user.
type ContactRef struct {
	Status    string  `json:"status"`
	RequestID *string `json:"requestId"`
}

// ContactVacancy is the vacancy a request is about.
type ContactVacancy struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

// ContactRequest is one request in the viewer's list.
type ContactRequest struct {
	ID        string          `json:"id"`
	Direction string          `json:"direction"` // in | out
	Status    string          `json:"status"`    // sent | incoming | open | declined (declined only for the one who declined)
	Message   string          `json:"message"`
	Vacancy   *ContactVacancy `json:"vacancy"`
	User      UserSummary     `json:"user"`
	CreatedAt string          `json:"createdAt"`
}

// ContactResult answers POST /contacts and the accept endpoint.
type ContactResult struct {
	Status     string  `json:"status"`
	RequestID  string  `json:"requestId"`
	TgUsername *string `json:"tgUsername"`
}

// UserSummary is the compact list shape.
type UserSummary struct {
	ID                string        `json:"id"`
	TgUsername        *string       `json:"tgUsername"`
	Name              *string       `json:"name"`
	Title             string        `json:"title"`
	ThumbnailURL      *string       `json:"thumbnailUrl"`
	VideoNoteThumbURL *string       `json:"videoNoteThumbUrl"`
	Location          string        `json:"location"`
	Skills            []string      `json:"skills"`
	Shortlist         Opt[StageRef] `json:"shortlist,omitzero"`
}

// AuthResponse is a session.
type AuthResponse struct {
	Token string `json:"token"`
	User  User   `json:"user"`
}

// Vacancy is a job post.
type Vacancy struct {
	ID               string   `json:"id"`
	UserID           string   `json:"userId"`
	Title            string   `json:"title"`
	Description      string   `json:"description"`
	Type             string   `json:"type"`
	Location         string   `json:"location"`
	ApplicationCount int      `json:"applicationCount"`
	Questions        []string `json:"questions"`
	CreatedAt        string   `json:"createdAt"`
	// Pay per month as the vacancy states it; null when it doesn't
	SalaryFrom *int    `json:"salaryFrom"`
	SalaryTo   *int    `json:"salaryTo"`
	Currency   *string `json:"currency"`
	// remote | office | hybrid
	Format *string `json:"format"`
	// junior | middle | senior | lead
	Grade  *string  `json:"grade"`
	Skills []string `json:"skills"`
}

// VacancyAuthor is who posted a vacancy.
type VacancyAuthor struct {
	ID                string  `json:"id"`
	Name              *string `json:"name"`
	TgUsername        *string `json:"tgUsername"`
	ThumbnailURL      *string `json:"thumbnailUrl"`
	VideoNoteThumbURL *string `json:"videoNoteThumbUrl"`
	Title             string  `json:"title"`
}

// VacancyDetail is one vacancy with its author and the viewer's application.
type VacancyDetail struct {
	Vacancy
	Author            VacancyAuthor `json:"author"`
	Applied           Opt[bool]     `json:"applied,omitzero"`
	ApplicationStatus Opt[string]   `json:"applicationStatus,omitzero"`
}

// VacancySearchResult is a vacancy in search results.
type VacancySearchResult struct {
	Vacancy
	Author VacancyAuthor `json:"author"`
}

// InterviewInfo is set when applying starts an interview in the bot.
type InterviewInfo struct {
	BotURL    *string `json:"botUrl"`
	Questions int     `json:"questions"`
}

// ApplyResult answers POST /vacancies/:id/apply.
type ApplyResult struct {
	Applied          bool           `json:"applied"`
	ApplicationCount int            `json:"applicationCount"`
	Interview        *InterviewInfo `json:"interview,omitempty"`
}

// InterviewAnswer is one video-note answer.
type InterviewAnswer struct {
	QuestionIndex int     `json:"questionIndex"`
	Question      string  `json:"question"`
	VideoURL      string  `json:"videoUrl"`
	ThumbURL      *string `json:"thumbUrl"`
	Duration      int     `json:"duration"`
	Transcript    *string `json:"transcript"`
}

// ApplicantUser is the applicant summary plus two profile facts.
type ApplicantUser struct {
	UserSummary
	Experience   int    `json:"experience"`
	Availability string `json:"availability"`
}

// VacancyApplicant is one applicant in the owner's list.
type VacancyApplicant struct {
	UserID      string            `json:"userId"`
	AppliedAt   string            `json:"appliedAt"`
	Score       int               `json:"score"`
	MatchReason string            `json:"matchReason"`
	AiScored    bool              `json:"aiScored"`
	Answers     []InterviewAnswer `json:"answers"`
	User        ApplicantUser     `json:"user"`
}

// ShortlistEntry is a saved candidate.
type ShortlistEntry struct {
	CandidateID string      `json:"candidateId"`
	Stage       string      `json:"stage"`
	Note        *string     `json:"note"`
	CreatedAt   string      `json:"createdAt"`
	UpdatedAt   string      `json:"updatedAt"`
	User        UserSummary `json:"user"`
}

// SearchFilters narrow the AI and keyword search.
type SearchFilters struct {
	Skills        []string `json:"skills,omitempty"`
	Location      string   `json:"location,omitempty"`
	ExperienceMin *float64 `json:"experienceMin,omitempty"`
	ExperienceMax *float64 `json:"experienceMax,omitempty"`
	Availability  []string `json:"availability,omitempty"`
}

// MatchDetails are extra AI notes on plans with detailed reasons.
type MatchDetails struct {
	Risks    string `json:"risks"`
	AskAbout string `json:"askAbout"`
}

// SearchResult is one candidate in POST /search.
type SearchResult struct {
	UserID      string        `json:"userId"`
	Score       int           `json:"score"`
	MatchReason string        `json:"matchReason"`
	Details     *MatchDetails `json:"details,omitempty"`
	User        User          `json:"user"`
}

// SearchResponse answers POST /search.
type SearchResponse struct {
	Results        []SearchResult `json:"results"`
	Query          string         `json:"query"`
	TotalUsers     int            `json:"totalUsers"`
	SearchTimeMs   int64          `json:"searchTimeMs"`
	Ranking        string         `json:"ranking"`
	AiLimitReached bool           `json:"aiLimitReached,omitempty"`
}

// BillingCounts are what the plan caps count.
type BillingCounts struct {
	Vacancies     int `json:"vacancies"`
	Shortlist     int `json:"shortlist"`
	SavedSearches int `json:"savedSearches"`
}

// BillingStatus answers GET /billing.
type BillingStatus struct {
	Plan            Plan                `json:"plan"`
	PlanUntil       *string             `json:"planUntil"`
	Usage           map[AiUsageKind]int `json:"usage"`
	Limits          PlanLimits          `json:"limits"`
	Counts          BillingCounts       `json:"counts"`
	PaymentsEnabled bool                `json:"paymentsEnabled"`
	// Only for an admin: what any plan costs them, in Stars
	AdminPriceStars int `json:"adminPriceStars,omitzero"`
}

// SavedSearch is a recruiter's saved AI search.
type SavedSearch struct {
	ID            string  `json:"id"`
	Query         string  `json:"query"`
	VacancyID     *string `json:"vacancyId"`
	VacancyTitle  *string `json:"vacancyTitle"`
	CreatedAt     string  `json:"createdAt"`
	LastCheckedAt string  `json:"lastCheckedAt"`
	NotifiedCount int     `json:"notifiedCount"`
}

// ProfileViewer is someone who opened the viewer's profile.
type ProfileViewer struct {
	ID           string  `json:"id"`
	Name         *string `json:"name"`
	TgUsername   *string `json:"tgUsername"`
	Title        string  `json:"title"`
	ThumbnailURL *string `json:"thumbnailUrl"`
	ViewedAt     string  `json:"viewedAt"`
}

// ProfileViewsSummary answers GET /me/views.
type ProfileViewsSummary struct {
	Views30d      int             `json:"views30d"`
	ShortlistedBy int             `json:"shortlistedBy"`
	Viewers       []ProfileViewer `json:"viewers"`
}

// CandidateAnalysis is the Max deep read of a candidate.
type CandidateAnalysis struct {
	Summary            string   `json:"summary"`
	FitScore           int      `json:"fitScore"`
	Strengths          []string `json:"strengths"`
	Risks              []string `json:"risks"`
	Inconsistencies    []string `json:"inconsistencies"`
	InterviewQuestions []string `json:"interviewQuestions"`
	Verdict            string   `json:"verdict"`
}

// CompareRank is one candidate in a comparison.
type CompareRank struct {
	UserID  string `json:"userId"`
	Rank    int    `json:"rank"`
	Summary string `json:"summary"`
}

// CompareResult is the Max side-by-side comparison.
type CompareResult struct {
	Ranking        []CompareRank `json:"ranking"`
	Recommendation string        `json:"recommendation"`
}

// VacancyDraft is a vacancy written from a brief.
// VacancyChatTurn is the assistant's answer in the vacancy dialog: a line for
// the recruiter and, once written, the whole vacancy (null while it is asking).
type VacancyChatTurn struct {
	Reply   string        `json:"reply"`
	Draft   *VacancyDraft `json:"draft"`
	Session string        `json:"session"`
}

type VacancyDraft struct {
	Title       string `json:"title"`
	Description string `json:"description"`
	Type        string `json:"type"`
	Location    string `json:"location"`
	// Up to MaxVacancyQuestions video questions for applicants
	Questions []string `json:"questions"`
	VacancyFacts
}

// VacancyFacts is what a vacancy says in a form filters can use; zero values
// mean it doesn't say.
type VacancyFacts struct {
	SalaryFrom int      `json:"salaryFrom"`
	SalaryTo   int      `json:"salaryTo"`
	Currency   string   `json:"currency"`
	Format     string   `json:"format"`
	Grade      string   `json:"grade"`
	Skills     []string `json:"skills"`
}

// What the vacancy filters choose from; mirrored in packages/types/src/vacancy.ts.
var (
	VacancyFormats    = []string{"remote", "office", "hybrid"}
	VacancyGrades     = []string{"junior", "middle", "senior", "lead"}
	VacancyCurrencies = []string{"RUB", "USD", "EUR", "USDT"}
)

const MaxVacancySkills = 12

// ProfileReview is how a candidate's own profile reads.
type ProfileReview struct {
	Score        int      `json:"score"`
	Summary      string   `json:"summary"`
	Strengths    []string `json:"strengths"`
	Improvements []string `json:"improvements"`
}

// ResumeProfile is what a resume says about its owner, to prefill the profile
// form. Fields the resume doesn't state are empty (0 for experience).
type ResumeProfile struct {
	Name       string   `json:"name"`
	Title      string   `json:"title"`
	Location   string   `json:"location"`
	Experience int      `json:"experience"`
	Skills     []string `json:"skills"`
	Bio        string   `json:"bio"`
}
