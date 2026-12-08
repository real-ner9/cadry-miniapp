package ai

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

func TestOpenAIProviderSendsStrictSchemaAndPlanModel(t *testing.T) {
	var body map[string]any
	var auth, path string
	reply := map[string]any{"content": `{"matches":[{"id":"u1","score":88,"reason":"Senior React","risks":"","askAbout":""}]}`}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		auth, path = r.Header.Get("Authorization"), r.URL.Path
		raw, _ := io.ReadAll(r.Body)
		json.Unmarshal(raw, &body)
		json.NewEncoder(w).Encode(map[string]any{"choices": []map[string]any{{"message": reply}}})
	}))
	defer server.Close()

	c := NewOpenAI("test-key", server.URL+"/v1/", map[types.Plan]string{types.PlanPro: "custom-pro"})
	users := []*types.User{candidateUser("u1", "Frontend")}
	opts := RankOpts{Opts: Opts{Plan: types.PlanPro, Language: "ru"}}

	matches, ok, err := c.Rank(context.Background(), "senior react", users, opts)
	if err != nil || !ok || len(matches) != 1 || matches[0].ID != "u1" || matches[0].Score != 88 {
		t.Fatalf("rank: %+v ok=%v err=%v", matches, ok, err)
	}
	if path != "/v1/chat/completions" || auth != "Bearer test-key" {
		t.Errorf("path %q auth %q", path, auth)
	}
	if body["model"] != "custom-pro" || body["reasoning_effort"] != "low" {
		t.Errorf("model %v effort %v", body["model"], body["reasoning_effort"])
	}
	format := body["response_format"].(map[string]any)
	js := format["json_schema"].(map[string]any)
	if format["type"] != "json_schema" || js["strict"] != true || js["schema"].(map[string]any)["additionalProperties"] != false {
		t.Errorf("response_format %v", format)
	}
	msgs := body["messages"].([]any)
	system := msgs[0].(map[string]any)
	if system["role"] != "system" || !strings.Contains(system["content"].(string), "write every sentence of your answer in Russian") {
		t.Errorf("system message %v", system)
	}

	// plans without an override keep the default model
	opts.Plan = types.PlanFree
	if _, _, err := c.Rank(context.Background(), "senior react", users, opts); err != nil || body["model"] != OpenAIModels[types.PlanFree] {
		t.Errorf("free model %v err %v", body["model"], err)
	}

	// a refusal is "no result", so the caller falls back to keywords
	reply = map[string]any{"content": "", "refusal": "I can't help with that"}
	if _, ok, err := c.Rank(context.Background(), "senior react", users, opts); ok || err != nil {
		t.Errorf("refusal: ok=%v err=%v", ok, err)
	}
}

func TestOpenAIProviderReportsAPIErrors(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, `{"error":{"message":"Your API key has expired."}}`, http.StatusUnauthorized)
	}))
	defer server.Close()

	c := NewOpenAI("test-key", server.URL, nil)
	_, ok, err := c.Rank(context.Background(), "go", []*types.User{candidateUser("u1", "Go")}, RankOpts{Opts: Opts{Plan: types.PlanFree}})
	if ok || err == nil || !strings.Contains(err.Error(), "expired") {
		t.Errorf("ok=%v err=%v", ok, err)
	}
	if NewOpenAI("", server.URL, nil) != nil {
		t.Error("no key should mean no client")
	}
}
