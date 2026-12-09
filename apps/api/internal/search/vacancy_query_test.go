package search

import (
	"reflect"
	"testing"
)

func TestVacancyQuery(t *testing.T) {
	docs := []VacancyDoc{
		{Title: "Senior Go developer", Description: "Пишем биллинг на Go и PostgreSQL.", Format: "remote", Grade: "senior", Skills: []string{"Go", "PostgreSQL"}},
		{Title: "Рекрутер в iGaming", Description: "Ищем разработчиков на Go и Node для Google-проектов.", Format: "office", Location: "Москва"},
		{Title: "React-разработчик", Description: "Интерфейсы на React и TypeScript.", Format: "hybrid", Grade: "middle", Skills: []string{"React", "TypeScript"}},
		{Title: "Медиабайер", Description: "Закупка трафика в Facebook.", Format: "remote"},
	}
	cases := []struct {
		query string
		want  []int
	}{
		// Slang, a level and a format, none of them written that way in the vacancy
		{"сеньор го разраб на удалёнку", []int{0}},
		// Word by word: the phrase itself is nowhere in the text
		{"react typescript", []int{2}},
		// A title match goes above a mention in the description
		{"go", []int{0, 1}},
		{"разработчика", []int{0, 2, 1}},
		{"москва", []int{1}},
		// A level and a format alone fit, but not once a stack is named that the vacancy lacks
		{"senior remote", []int{0}},
		{"middle react разработчик", []int{2}},
		{"senior python разработчик", []int{}},
		{"кладовщик", []int{}},
		{"", []int{0, 1, 2, 3}},
	}
	for _, c := range cases {
		if got := VacancyQuery(c.query, docs); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%q: got %v, want %v", c.query, got, c.want)
		}
	}
}
