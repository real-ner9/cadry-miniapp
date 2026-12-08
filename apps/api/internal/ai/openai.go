package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// OpenAIModels are the defaults for AI_PROVIDER=openai, one per plan like
// PlanModels. OPENAI_MODELS overrides them.
var OpenAIModels = map[types.Plan]string{
	types.PlanFree: "gpt-5.4-nano",
	types.PlanPro:  "gpt-5.4-mini",
	types.PlanMax:  "gpt-5.4",
}

// openAI is the alternative backend: the same structured requests sent to an
// OpenAI-compatible chat completions API.
type openAI struct {
	apiKey  string
	baseURL string
	models  map[types.Plan]string
	http    *http.Client
}

// NewOpenAI returns a client that asks an OpenAI-compatible API instead of
// Claude, or nil when no key is configured. models may be partial or nil.
func NewOpenAI(apiKey, baseURL string, models map[types.Plan]string) *Client {
	if apiKey == "" {
		return nil
	}
	merged := map[types.Plan]string{}
	for plan, model := range OpenAIModels {
		merged[plan] = model
		if m := models[plan]; m != "" {
			merged[plan] = m
		}
	}
	return &Client{openai: &openAI{
		apiKey:  apiKey,
		baseURL: strings.TrimRight(baseURL, "/"),
		models:  merged,
		http:    &http.Client{Timeout: 3 * time.Minute},
	}}
}

func (o *openAI) askStructured(ctx context.Context, plan types.Plan, system, prompt string, schema map[string]any, effort Effort, out any) (bool, error) {
	body, err := json.Marshal(map[string]any{
		"model": o.models[plan],
		"messages": []map[string]string{
			{"role": "system", "content": system},
			{"role": "user", "content": prompt},
		},
		"reasoning_effort":      string(effort),
		"max_completion_tokens": 16000,
		"response_format": map[string]any{
			"type":        "json_schema",
			"json_schema": map[string]any{"name": "answer", "strict": true, "schema": schema},
		},
	})
	if err != nil {
		return false, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, o.baseURL+"/chat/completions", bytes.NewReader(body))
	if err != nil {
		return false, err
	}
	req.Header.Set("Authorization", "Bearer "+o.apiKey)
	req.Header.Set("Content-Type", "application/json")

	res, err := o.http.Do(req)
	if err != nil {
		return false, err
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 4<<20))
	if err != nil {
		return false, err
	}
	if res.StatusCode != http.StatusOK {
		return false, fmt.Errorf("openai: %s: %.300s", res.Status, raw)
	}

	var reply struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
				Refusal string `json:"refusal"`
			} `json:"message"`
		} `json:"choices"`
		Usage struct {
			In  int `json:"prompt_tokens"`
			Out int `json:"completion_tokens"`
		} `json:"usage"`
	}
	if err := json.Unmarshal(raw, &reply); err != nil || len(reply.Choices) == 0 {
		return false, nil
	}
	slog.Info("ai request", "model", o.models[plan], "inputTokens", reply.Usage.In, "outputTokens", reply.Usage.Out)
	msg := reply.Choices[0].Message
	if msg.Refusal != "" {
		return false, nil
	}
	if err := json.Unmarshal([]byte(msg.Content), out); err != nil {
		return false, nil
	}
	return true, nil
}
