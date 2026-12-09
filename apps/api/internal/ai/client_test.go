package ai

import (
	"context"
	"encoding/json"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"fmt"
	"strings"
	"testing"

	"github.com/anthropics/anthropic-sdk-go/v2/option"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// fakeClaude answers /v1/messages with a fixed text block and records the request.
type fakeClaude struct {
	server   *httptest.Server
	body     map[string]any
	betas    string
	reply    string
	stop     string
	requests int
}

func newFakeClaude(t *testing.T) *fakeClaude {
	f := &fakeClaude{stop: "end_turn"}
	f.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.requests++
		if r.URL.Path != "/v1/messages" {
			t.Errorf("unexpected path %s", r.URL.Path)
		}
		f.betas = r.Header.Get("anthropic-beta")
		raw, _ := io.ReadAll(r.Body)
		f.body = map[string]any{}
		json.Unmarshal(raw, &f.body)
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{
			"id": "msg_test", "type": "message", "role": "assistant", "model": f.body["model"],
			"content":     []map[string]any{{"type": "text", "text": f.reply}},
			"stop_reason": f.stop,
			"usage":       map[string]any{"input_tokens": 10, "output_tokens": 10},
		})
	}))
	t.Cleanup(f.server.Close)
	return f
}

func (f *fakeClaude) client() *Client {
	return New("test-key", option.WithBaseURL(f.server.URL), option.WithMaxRetries(0))
}

func candidateUser(id, title string) *types.User {
	name := "Ann " + id
	resume := strings.Repeat("resume  text ", 400)
	return &types.User{ID: id, Name: &name, TgFirstName: "Ann", Title: title, Experience: 6, Location: "Berlin",
		Availability: "immediate", Skills: []string{"React", "TypeScript"}, Bio: "Builds UIs", ResumeText: &resume}
}

func TestRankSendsPlanModelSchemaAndFallbacks(t *testing.T) {
	f := newFakeClaude(t)
	f.reply = `{"matches":[{"id":"u1","score":91.6,"reason":"Senior React","risks":"No Go","askAbout":"Testing"},{"id":"ghost","score":80,"reason":"x","risks":"","askAbout":""}]}`
	c := f.client()

	matches, ok, err := c.Rank(context.Background(), "senior react", []*types.User{candidateUser("u1", "Frontend"), candidateUser("u2", "Designer")},
		RankOpts{Opts: Opts{Plan: types.PlanPro, Language: "ru"}})
	if err != nil || !ok {
		t.Fatalf("rank: ok=%v err=%v", ok, err)
	}
	if len(matches) != 1 || matches[0].ID != "u1" || matches[0].Score != 92 || matches[0].Details == nil || matches[0].Details.AskAbout != "Testing" {
		t.Fatalf("matches: %+v", matches)
	}

	if f.body["model"] != "claude-sonnet-5-5" {
		t.Errorf("model %v", f.body["model"])
	}
	// the reply language is fixed in the system prompt, not only asked for after the profiles
	if system, _ := json.Marshal(f.body["system"]); !strings.Contains(string(system), "write every sentence of your answer in Russian") {
		t.Errorf("system prompt has no language rule: %s", system)
	}
	if f.body["fallbacks"] != "default" || !strings.Contains(f.betas, "server-side-fallback-2026-07-01") {
		t.Errorf("fallbacks %v, betas %q", f.body["fallbacks"], f.betas)
	}
	out := f.body["output_config"].(map[string]any)
	if out["effort"] != "low" {
		t.Errorf("effort %v", out["effort"])
	}
	format := out["format"].(map[string]any)
	schema := format["schema"].(map[string]any)
	if format["type"] != "json_schema" || schema["additionalProperties"] != false {
		t.Errorf("format %v", format)
	}
	item := schema["properties"].(map[string]any)["matches"].(map[string]any)["items"].(map[string]any)
	if _, detailed := item["properties"].(map[string]any)["risks"]; !detailed {
		t.Error("pro plan should ask for risks")
	}

	msgs := f.body["messages"].([]any)
	prompt := msgs[0].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)
	if !strings.Contains(prompt, "Write all text in Russian.") || !strings.Contains(prompt, "resume excerpt: ") {
		t.Errorf("prompt: %.300s", prompt)
	}
	if strings.Contains(prompt, strings.Repeat("resume text ", 200)) {
		t.Error("the resume should be cut to an excerpt")
	}
}

func TestFreePlanUsesHaikuWithoutFallbacks(t *testing.T) {
	f := newFakeClaude(t)
	f.reply = `{"score":70,"summary":"ok","strengths":["a"],"improvements":["b"]}`
	review, err := f.client().ReviewProfile(context.Background(), candidateUser("u1", "Dev"), Opts{Plan: types.PlanFree, Language: "en"})
	if err != nil || review == nil || review.Score != 70 {
		t.Fatalf("review %+v err %v", review, err)
	}
	if f.body["model"] != "claude-haiku-5-5" || f.body["fallbacks"] != nil || f.betas != "" {
		t.Errorf("model %v fallbacks %v betas %q", f.body["model"], f.body["fallbacks"], f.betas)
	}
}

func TestRefusalAndBadJSONGiveNoResult(t *testing.T) {
	f := newFakeClaude(t)
	f.stop, f.reply = "refusal", ""
	if _, ok, err := f.client().Rank(context.Background(), "q", []*types.User{candidateUser("u1", "x")}, RankOpts{Opts: Opts{Plan: types.PlanMax}}); ok || err != nil {
		t.Fatalf("refusal: ok=%v err=%v", ok, err)
	}
	f.stop, f.reply = "end_turn", "not json"
	draft, err := f.client().DraftVacancy(context.Background(), "barista mornings", Opts{Plan: types.PlanMax})
	if draft != nil || err != nil {
		t.Fatalf("bad json: %+v %v", draft, err)
	}
}

func TestCompareKeepsKnownIdsInRankOrder(t *testing.T) {
	f := newFakeClaude(t)
	f.reply = `{"ranking":[{"userId":"b","rank":2,"summary":"two"},{"userId":"zzz","rank":1,"summary":"?"},{"userId":"a","rank":1,"summary":"one"}],"recommendation":"pick a"}`
	res, err := f.client().CompareCandidates(context.Background(), []*types.User{candidateUser("a", "x"), candidateUser("b", "y")}, "", Opts{Plan: types.PlanMax})
	if err != nil || res == nil || len(res.Ranking) != 2 || res.Ranking[0].UserID != "a" || res.Ranking[1].UserID != "b" {
		t.Fatalf("compare %+v err %v", res, err)
	}
	if f.body["output_config"].(map[string]any)["effort"] != "medium" {
		t.Error("compare runs at medium effort")
	}
}

func TestTranscriberSendsAnOpenAICompatibleForm(t *testing.T) {
	var got map[string]string
	var auth string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		auth = r.Header.Get("Authorization")
		_, params, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
		reader := multipart.NewReader(r.Body, params["boundary"])
		got = map[string]string{}
		for {
			part, err := reader.NextPart()
			if err != nil {
				break
			}
			b, _ := io.ReadAll(part)
			if part.FormName() == "file" {
				got["file"] = part.FileName() + ":" + part.Header.Get("Content-Type") + ":" + string(b)
			} else {
				got[part.FormName()] = string(b)
			}
		}
		w.Write([]byte(`{"text":"  I shipped it  "}`))
	}))
	defer server.Close()

	tr := &HTTPTranscriber{APIKey: "k", BaseURL: server.URL + "/", Model: "whisper"}
	text, ok := tr.Transcribe(context.Background(), []byte("mp4"), "ru")
	if !ok || text != "I shipped it" {
		t.Fatalf("got %q ok=%v", text, ok)
	}
	if auth != "Bearer k" || got["model"] != "whisper" || got["language"] != "ru" || got["response_format"] != "json" || got["file"] != "answer.mp4:video/mp4:mp4" {
		t.Fatalf("form %v auth %q", got, auth)
	}
	if (&HTTPTranscriber{}).Enabled() {
		t.Fatal("no key means off")
	}
}

func TestBlankRankingIsTreatedAsNoResult(t *testing.T) {
	f := newFakeClaude(t)
	f.reply = `{"matches":[{"id":"u1","score":0,"reason":"","risks":"","askAbout":""}]}`
	if m, ok, err := f.client().Rank(context.Background(), "q", []*types.User{candidateUser("u1", "x")}, RankOpts{Opts: Opts{Plan: types.PlanPro}}); ok || err != nil || m != nil {
		t.Fatalf("blank entries: m=%v ok=%v err=%v", m, ok, err)
	}
	f.reply = `{"matches":[]}`
	if m, ok, err := f.client().Rank(context.Background(), "q", []*types.User{candidateUser("u1", "x")}, RankOpts{Opts: Opts{Plan: types.PlanPro}}); !ok || err != nil || len(m) != 0 {
		t.Fatalf("no fits is a valid answer: m=%v ok=%v err=%v", m, ok, err)
	}
}

func TestExtractProfileUsesTheCheapestModelAndCleansTheReply(t *testing.T) {
	f := newFakeClaude(t)
	f.reply = `{"name":" Ann Lee ","title":"Go Developer","location":"","experience":61.4,"skills":["Go"," ","Kafka"],"bio":"I build billing."}`
	p, err := f.client().ExtractProfile(context.Background(), "ANN LEE\nGo Developer\n7 years")
	if err != nil || p == nil {
		t.Fatalf("extract: %+v %v", p, err)
	}
	if p.Name != "Ann Lee" || p.Title != "Go Developer" || p.Location != "" || p.Experience != 50 || len(p.Skills) != 2 || p.Bio != "I build billing." {
		t.Errorf("profile: %+v", p)
	}
	if f.body["model"] != PlanModels[types.PlanFree] {
		t.Errorf("model %v", f.body["model"])
	}
	msgs := f.body["messages"].([]any)
	prompt := msgs[0].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)
	if !strings.Contains(prompt, "<resume>\nANN LEE") {
		t.Errorf("prompt: %q", prompt)
	}

	// a refusal or an unparsable reply is "nothing to fill", not an error
	f.reply = "sorry"
	if p, err := f.client().ExtractProfile(context.Background(), "x"); p != nil || err != nil {
		t.Errorf("bad reply: %+v %v", p, err)
	}
}

func TestFitVacanciesKeepsGoodFitsBestFirst(t *testing.T) {
	f := newFakeClaude(t)
	f.reply = `{"fits":[{"n":3,"fit":70},{"n":1,"fit":95},{"n":2,"fit":20},{"n":9,"fit":90},{"n":1,"fit":60}]}`
	vs := []VacancyBrief{{Title: "Go developer", Type: "fulltime"}, {Title: "IT recruiter (Go)", Type: "fulltime"}, {Title: "Node.js backend", Type: "contract", Location: "Remote", Description: "API  and\nqueues"}}
	fits, err := f.client().FitVacancies(context.Background(), candidateUser("a", "Go Developer"), vs)
	if err != nil || len(fits) != 2 || fits[0].Index != 0 || fits[1].Index != 2 {
		t.Fatalf("fits %+v err %v", fits, err)
	}
	if f.body["model"] != PlanModels[types.PlanFree] {
		t.Errorf("model %v", f.body["model"])
	}
	msgs := f.body["messages"].([]any)
	prompt := msgs[0].(map[string]any)["content"].([]any)[0].(map[string]any)["text"].(string)
	if !strings.Contains(prompt, "3. Node.js backend [contract, Remote] API and queues") {
		t.Errorf("prompt: %q", prompt)
	}
	f.reply = "sorry"
	if fits, err := f.client().FitVacancies(context.Background(), candidateUser("a", "x"), vs); fits != nil || err != nil {
		t.Errorf("bad reply: %+v %v", fits, err)
	}
}

// The vacancy dialog: a question while the role is unclear, the whole vacancy once it isn't.
func TestVacancyChatAsksThenWrites(t *testing.T) {
	f := newFakeClaude(t)
	f.reply = `{"reply":"Who do you need?","ready":false,"title":"","description":"","type":"fulltime","location":"","questions":[]}`
	turn, err := f.client().VacancyChat(context.Background(), []ChatMessage{{Role: "user", Content: "need a person"}}, nil, Opts{Plan: types.PlanFree})
	if err != nil || turn == nil || turn.Draft != nil || turn.Reply != "Who do you need?" {
		t.Fatalf("question: %+v %v", turn, err)
	}

	f.reply = `{"reply":"Made it remote.","ready":true,"title":"Go developer","description":"Intro","type":"contract","location":"Remote","questions":["a","b","c","d"]}`
	current := &types.VacancyDraft{Title: "Go developer", Description: "Intro", Type: "fulltime", Questions: []string{"a"}}
	turn, err = f.client().VacancyChat(context.Background(), []ChatMessage{
		{Role: "user", Content: "Go developer"}, {Role: "assistant", Content: "Here it is."}, {Role: "user", Content: "make it remote"},
	}, current, Opts{Plan: types.PlanFree})
	if err != nil || turn == nil || turn.Draft == nil || turn.Draft.Location != "Remote" || len(turn.Draft.Questions) != types.MaxVacancyQuestions {
		t.Fatalf("draft: %+v %v", turn, err)
	}
	// the vacancy as it stands and the whole dialog go to the model
	prompt := fmt.Sprint(f.body["messages"])
	if !strings.Contains(prompt, "<current_vacancy>") || !strings.Contains(prompt, "make it remote") || !strings.Contains(prompt, "<assistant>") {
		t.Errorf("prompt: %s", prompt)
	}
}
