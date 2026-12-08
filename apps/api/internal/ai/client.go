// Package ai talks to Claude (or, with AI_PROVIDER=openai, to an OpenAI-compatible API): candidate ranking, analysis, comparison,
// vacancy drafts and profile reviews, each as one structured-output request.
// Speech-to-text of video notes lives here too (transcribe.go).
package ai

import (
	"context"
	"encoding/json"
	"math"
	"regexp"
	"strings"

	"github.com/anthropics/anthropic-sdk-go/v2"
	"github.com/anthropics/anthropic-sdk-go/v2/option"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// PlanModels: each plan ranks and analyses with its own model, cheaper for free, sharper for Max.
var PlanModels = map[types.Plan]string{
	types.PlanFree: "claude-haiku-5-5",
	types.PlanPro:  "claude-sonnet-5-5",
	types.PlanMax:  "claude-opus-5-5",
}

// Effort is how hard the model works on one request.
type Effort string

const (
	EffortLow    Effort = "low"
	EffortMedium Effort = "medium"
)

// Client is nil-safe: a nil *Client means AI is off.
type Client struct {
	api    anthropic.Client
	openai *openAI // set when another provider answers instead of Claude
}

// New returns a client, or nil when no key is configured. Extra options are
// for tests (a fake base URL).
func New(apiKey string, opts ...option.RequestOption) *Client {
	if apiKey == "" {
		return nil
	}
	return &Client{api: anthropic.NewClient(append([]option.RequestOption{option.WithAPIKey(apiKey)}, opts...)...)}
}

// Opts are the viewer's plan (which picks the model) and reply language.
type Opts struct {
	Plan     types.Plan
	Language string
}

// ReplyLanguage names the language for the prompt.
func ReplyLanguage(lang string) string {
	if lang == "ru" {
		return "Russian"
	}
	return "English"
}

// LanguageRule is the system-prompt line that fixes the reply language. The
// profiles are often in another language than the reader's, and the smaller
// model follows the material's language unless told this firmly.
func LanguageRule(lang string) string {
	name := ReplyLanguage(lang)
	return "Language: write every sentence of your answer in " + name + ", whatever language the profiles and the request are in. " +
		"Keep names, job titles and technology names as written; everything else must be " + name + "."
}

// askStructured sends one request whose reply must match schema and decodes
// it into out. It returns false when the model declines or the reply doesn't
// parse, so callers can fall back. Paid models get Anthropic's server-side
// fallback: a policy decline is re-served by another model in the same call.
func (c *Client) askStructured(ctx context.Context, plan types.Plan, system, prompt string, schema map[string]any, effort Effort, out any) (bool, error) {
	if c.openai != nil {
		return c.openai.askStructured(ctx, plan, system, prompt, schema, effort, out)
	}
	model := PlanModels[plan]
	params := anthropic.BetaMessageNewParams{
		Model:     anthropic.Model(model),
		MaxTokens: 16000,
		System:    []anthropic.BetaTextBlockParam{{Text: system}},
		Messages:  []anthropic.BetaMessageParam{anthropic.NewBetaUserMessage(anthropic.NewBetaTextBlock(prompt))},
		OutputConfig: anthropic.BetaOutputConfigParam{
			Effort: anthropic.BetaOutputConfigEffort(effort),
			Format: anthropic.BetaJSONOutputFormatParam{Schema: schema},
		},
	}
	// Haiku has no server-side fallback
	if plan != types.PlanFree {
		params.Betas = []anthropic.AnthropicBeta{anthropic.AnthropicBetaServerSideFallback2026_07_01}
		params.Fallbacks = anthropic.BetaFallbacksParamOfDefault()
	}

	res, err := c.api.Beta.Messages.New(ctx, params)
	if err != nil {
		return false, err
	}
	if res.StopReason == anthropic.BetaStopReasonRefusal {
		return false, nil
	}
	var text strings.Builder
	for _, block := range res.Content {
		if block.Type == "text" {
			text.WriteString(block.Text)
		}
	}
	if err := json.Unmarshal([]byte(text.String()), out); err != nil {
		return false, nil
	}
	return true, nil
}

var whitespace = regexp.MustCompile(`\s+`)

// DescribeCandidate is the plain-text profile for prompts. resumeChars caps
// the resume; a negative value sends the whole resume.
func DescribeCandidate(u *types.User, resumeChars int) string {
	name := u.TgFirstName
	if u.Name != nil {
		name = *u.Name
	}
	lines := []string{
		"id: " + u.ID,
		"name: " + name,
		"title: " + u.Title,
		"experience: " + itoa(u.Experience) + " years",
		"location: " + u.Location,
		"availability: " + u.Availability,
		"skills: " + strings.Join(u.Skills, ", "),
	}
	if u.Bio != "" {
		lines = append(lines, "bio: "+u.Bio)
	}
	if u.ResumeText != nil {
		resume := strings.TrimSpace(whitespace.ReplaceAllString(*u.ResumeText, " "))
		if resume != "" {
			label := "resume"
			if resumeChars >= 0 {
				label = "resume excerpt"
				resume = utf16Prefix(resume, resumeChars)
			}
			lines = append(lines, label+": "+resume)
		}
	}
	return strings.Join(lines, "\n")
}

// ClampScore keeps a score within 0..100, rounded like Math.round.
func ClampScore(n float64) int {
	r := math.Floor(n + 0.5)
	if r < 0 || math.IsNaN(r) {
		return 0
	}
	if r > 100 {
		return 100
	}
	return int(r)
}

func itoa(n int) string {
	b, _ := json.Marshal(n)
	return string(b)
}

// utf16Prefix cuts s to n characters the way String.slice does for text
// without surrogate pairs; it never splits a rune.
func utf16Prefix(s string, n int) string {
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n])
}

// Schema helpers: structured outputs need every object closed and every field required.
func object(props map[string]any) map[string]any {
	required := make([]string, 0, len(props))
	for k := range props {
		required = append(required, k)
	}
	return map[string]any{"type": "object", "properties": props, "required": required, "additionalProperties": false}
}

func str() map[string]any { return map[string]any{"type": "string"} }
func num() map[string]any { return map[string]any{"type": "number"} }
func arrayOf(item map[string]any) map[string]any {
	return map[string]any{"type": "array", "items": item}
}
