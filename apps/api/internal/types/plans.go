// Package types holds the API's JSON shapes and the product constants the
// web app also knows (packages/types). The JSON must match those TypeScript
// types field for field; test/api.test.ts checks the shared constants.
package types

// Plan is "free", "pro" or "max".
type Plan string

const (
	PlanFree Plan = "free"
	PlanPro  Plan = "pro"
	PlanMax  Plan = "max"
)

// PlanFeature is a paid feature a plan unlocks.
type PlanFeature string

const (
	FeatureDetailedReasons  PlanFeature = "detailedReasons"
	FeatureApplicantScoring PlanFeature = "applicantScoring"
	FeatureSavedSearches    PlanFeature = "savedSearches"
	FeatureProfileViewers   PlanFeature = "profileViewers"
	FeatureDeepAnalysis     PlanFeature = "deepAnalysis"
	FeatureCompare          PlanFeature = "compare"
)

// AiUsageKind is a metered AI action, counted per user per UTC day.
type AiUsageKind string

const (
	UsageSearch        AiUsageKind = "search"
	UsageAnalysis      AiUsageKind = "analysis"
	UsageCompare       AiUsageKind = "compare"
	UsageVacancyDraft  AiUsageKind = "vacancyDraft"
	UsageProfileReview AiUsageKind = "profileReview"
)

// UsageKinds lists every metered action in the order the web shows them.
var UsageKinds = []AiUsageKind{UsageSearch, UsageAnalysis, UsageCompare, UsageVacancyDraft, UsageProfileReview}

// DailyLimits are the per-day caps; 0 means the plan doesn't include the action.
type DailyLimits struct {
	Search        int `json:"search"`
	Analysis      int `json:"analysis"`
	Compare       int `json:"compare"`
	VacancyDraft  int `json:"vacancyDraft"`
	ProfileReview int `json:"profileReview"`
}

// Get returns the cap for one kind.
func (d DailyLimits) Get(kind AiUsageKind) int {
	switch kind {
	case UsageSearch:
		return d.Search
	case UsageAnalysis:
		return d.Analysis
	case UsageCompare:
		return d.Compare
	case UsageVacancyDraft:
		return d.VacancyDraft
	case UsageProfileReview:
		return d.ProfileReview
	}
	return 0
}

// PlanLimits is everything a plan allows.
type PlanLimits struct {
	Daily     DailyLimits `json:"daily"`
	Vacancies int         `json:"vacancies"`
	// nil means unlimited
	Shortlist     *int          `json:"shortlist"`
	SavedSearches int           `json:"savedSearches"`
	// Contact requests a day to people who haven't applied to the sender's vacancies
	ContactRequests int `json:"contactRequests"`
	Features      []PlanFeature `json:"features"`
	// Price for 30 days in Telegram Stars; 0 for free
	PriceStars int `json:"priceStars"`
}

func intp(n int) *int { return &n }

// Limits mirrors PLAN_LIMITS in packages/types/src/billing.ts.
var Limits = map[Plan]PlanLimits{
	PlanFree: {
		Daily:         DailyLimits{Search: 5, VacancyDraft: 3, ProfileReview: 1},
		Vacancies:     1,
		Shortlist:     intp(20),
		SavedSearches: 0,
		ContactRequests: 5,
		Features:      []PlanFeature{},
		PriceStars:    0,
	},
	PlanPro: {
		Daily:         DailyLimits{Search: 100, VacancyDraft: 15, ProfileReview: 5},
		Vacancies:     5,
		Shortlist:     nil,
		SavedSearches: 5,
		ContactRequests: 40,
		Features:      []PlanFeature{FeatureDetailedReasons, FeatureApplicantScoring, FeatureSavedSearches, FeatureProfileViewers},
		PriceStars:    750,
	},
	PlanMax: {
		Daily:         DailyLimits{Search: 300, Analysis: 30, Compare: 15, VacancyDraft: 30, ProfileReview: 10},
		Vacancies:     20,
		Shortlist:     nil,
		SavedSearches: 20,
		ContactRequests: 150,
		Features: []PlanFeature{
			FeatureDetailedReasons, FeatureApplicantScoring, FeatureSavedSearches, FeatureProfileViewers,
			FeatureDeepAnalysis, FeatureCompare,
		},
		PriceStars: 2000,
	},
}

// PlanHas reports whether a plan unlocks a feature.
func PlanHas(plan Plan, feature PlanFeature) bool {
	for _, f := range Limits[plan].Features {
		if f == feature {
			return true
		}
	}
	return false
}

// IsPaidPlan reports whether v names a plan that can be bought.
func IsPaidPlan(v string) bool { return v == string(PlanPro) || v == string(PlanMax) }

// PlanLimitError is the machine-readable error code of a 403 for a plan cap or a locked feature.
const PlanLimitError = "plan_limit"

// LegalVersion mirrors LEGAL_VERSION in packages/types/src/legal.ts.
const LegalVersion = "2026-10-27"

// ReportReasons mirrors REPORT_REASONS.
var ReportReasons = []string{"video", "fake", "spam", "offensive", "other"}

// ShortlistStages mirrors SHORTLIST_STAGES, in board order.
var ShortlistStages = []string{"new", "contacted", "interview", "offer", "rejected"}

// IsShortlistStage reports whether v is a known stage.
func IsShortlistStage(v string) bool {
	for _, s := range ShortlistStages {
		if s == v {
			return true
		}
	}
	return false
}

// Vacancy questions: candidates answer each with a video note in the bot.
const (
	MaxVacancyQuestions = 3
	MaxQuestionLength   = 200
)
