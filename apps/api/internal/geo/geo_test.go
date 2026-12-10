package geo

import "testing"

func names(list []City) []string {
	out := []string{}
	for _, c := range list {
		out = append(out, c.Name)
	}
	return out
}

func TestSearch(t *testing.T) {
	first := func(typed string) City {
		found := Search(typed, 8)
		if len(found) == 0 {
			t.Fatalf("%q: nothing found", typed)
		}
		return found[0]
	}
	if c := first("моск"); c.Name != "Moscow" || c.NameRu != "Москва" || c.Country != "RU" {
		t.Errorf("моск: got %+v", c)
	}
	if c := first("berl"); c.Name != "Berlin" || c.Country != "DE" {
		t.Errorf("berl: got %+v", c)
	}
	// A later word, "ё" typed as "е", and a name with a hyphen typed with a space
	if c := first("петербург"); c.NameRu != "Санкт-Петербург" {
		t.Errorf("петербург: got %+v", c)
	}
	if c := first("орел"); c.NameRu != "Орёл" {
		t.Errorf("орел: got %+v", c)
	}
	if c := first("санкт пет"); c.NameRu != "Санкт-Петербург" {
		t.Errorf("санкт пет: got %+v", c)
	}
	if got := Search("zzzzqq", 8); len(got) != 0 {
		t.Errorf("zzzzqq: got %v", names(got))
	}
	if got := Search("а", 5); len(got) != 5 {
		t.Errorf("limit: got %d", len(got))
	}
}

func TestNames(t *testing.T) {
	got := Names("москва")
	if len(got) != 2 || got[0] != "Moscow" || got[1] != "Москва" {
		t.Errorf("москва: got %v", got)
	}
	if got := Names("моск"); got != nil {
		t.Errorf("a part of a name is not a city: got %v", got)
	}
}
