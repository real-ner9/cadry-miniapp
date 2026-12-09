package search

import "testing"

func TestVacanciesMatchSkillsAsWholeWords(t *testing.T) {
	vs := []VacancyText{
		{"Google Ads specialist", "JavaScript is a plus"},
		{"Backend-разработчик (Go)", "PostgreSQL, Kafka"},
		{"Media buyer", "We write our tools in Go and Java."},
		{"Senior Developer", "Nothing in common"},
	}
	res := Vacancies([]string{"Go", "Java", "PostgreSQL"}, "Senior Go Developer", vs)
	if len(res) != 2 || res[0].Index != 1 || res[1].Index != 2 {
		t.Fatalf("matches: %+v", res)
	}
	if got := res[0].Matched; len(got) != 2 || got[0] != "Go" || got[1] != "PostgreSQL" {
		t.Fatalf("matched skills: %v", got)
	}
}

func TestVacanciesMatchTitleWords(t *testing.T) {
	res := Vacancies(nil, "Медиабайер Facebook", []VacancyText{{"Senior медиабайер", ""}, {"Senior Designer", ""}})
	if len(res) != 1 || res[0].Index != 0 {
		t.Fatalf("matches: %+v", res)
	}
}
