package search

import (
	"strings"
	"testing"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

var (
	react  = Candidate{ID: "react", Skills: []string{"React", "TypeScript"}, Title: "Frontend Developer", Experience: 6, Location: "Berlin", Availability: "immediate"}
	devops = Candidate{ID: "devops", Skills: []string{"Kubernetes", "AWS"}, Title: "DevOps Engineer", Experience: 2, Location: "Remote", Availability: "immediate"}
	junior = Candidate{ID: "junior", Skills: []string{"React"}, Title: "Junior React Developer", Experience: 1, Bio: "learning typescript", Availability: "immediate"}
)

func ids(s []Scored) []string {
	out := []string{}
	for _, r := range s {
		out = append(out, r.Candidate.ID)
	}
	return out
}

func TestRanksSkillAndTitleMatchesFirst(t *testing.T) {
	res := Users([]Candidate{devops, junior, react}, "frontend typescript", nil)
	if got := strings.Join(ids(res), ","); got != "react,junior" {
		t.Fatalf("order: %s", got)
	}
	if res[0].Score <= res[1].Score {
		t.Fatal("react should score higher")
	}
	if !strings.Contains(res[0].MatchReason, "Skills: TypeScript") || !strings.Contains(res[0].MatchReason, "Title: Frontend Developer") {
		t.Fatalf("reason: %s", res[0].MatchReason)
	}
}

func TestScoresStayWithin0To100(t *testing.T) {
	for _, r := range Users([]Candidate{react, devops, junior}, "react typescript frontend berlin", nil) {
		if r.Score < 0 || r.Score > 100 {
			t.Fatalf("score %d", r.Score)
		}
	}
}

func TestSeniorityWords(t *testing.T) {
	if Users([]Candidate{react, junior}, "senior react", nil)[0].Candidate.ID != "react" {
		t.Fatal("senior should prefer react")
	}
	if Users([]Candidate{react, junior}, "junior react", nil)[0].Candidate.ID != "junior" {
		t.Fatal("junior should prefer junior")
	}
}

func TestFilters(t *testing.T) {
	five := 5.0
	if got := strings.Join(ids(Users([]Candidate{react, junior}, "react", &types.SearchFilters{ExperienceMin: &five})), ","); got != "react" {
		t.Fatalf("experienceMin: %s", got)
	}
	if len(Users([]Candidate{react, junior}, "react", &types.SearchFilters{Location: "berlin"})) != 1 {
		t.Fatal("location")
	}
	if len(Users([]Candidate{react, junior}, "react", &types.SearchFilters{Availability: []string{"2weeks"}})) != 0 {
		t.Fatal("availability")
	}
	if got := strings.Join(ids(Users([]Candidate{react, junior}, "react", &types.SearchFilters{Skills: []string{"typescript"}})), ","); got != "react" {
		t.Fatalf("skills: %s", got)
	}
}

func TestEmptyQueryIsFeatured(t *testing.T) {
	res := Users([]Candidate{react, devops}, "   ", nil)
	if len(res) != 2 {
		t.Fatal("expected everyone")
	}
	for _, r := range res {
		if r.MatchReason != "Featured Talent" || r.Score < 85 {
			t.Fatalf("bad featured row %+v", r)
		}
	}
}

func TestIndexMapsBackToInput(t *testing.T) {
	in := []Candidate{devops, react}
	res := Users(in, "react", nil)
	if in[res[0].Index].ID != "react" {
		t.Fatal("index should point at the input row")
	}
}

func TestSlangAndFillerInTheRequest(t *testing.T) {
	node := Candidate{ID: "node", Title: "Senior Fullstack-разработчик", Skills: []string{"Node.js", "React"}, Experience: 6}
	res := Users([]Candidate{devops, node}, "Фуллстек дев на ноде.", nil)
	if len(res) == 0 || res[0].Candidate.ID != "node" || res[0].Score < 20 {
		t.Fatalf("slang request: %+v", res)
	}
	if got := strings.Join(queryTokens("ищу сеньор гошника с кубером"), " "); got != "senior go kubernetes" {
		t.Fatalf("tokens: %q", got)
	}
}
