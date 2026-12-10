// Package geo suggests cities as someone types. The list is built into the
// binary (cities of 15 000 people or more, English and Russian names, from
// GeoNames, CC BY 4.0; rebuilt by cmd/buildcities), so nothing a person types
// leaves the server.
package geo

import (
	"bufio"
	"bytes"
	"compress/gzip"
	_ "embed"
	"sort"
	"strconv"
	"strings"
	"sync"
)

//go:embed cities.tsv.gz
var packed []byte

// City is one suggestion. NameRu is empty when the city has no Russian name on record.
type City struct {
	Name    string `json:"name"`
	NameRu  string `json:"nameRu"`
	Country string `json:"country"`
	// How the names are matched: lower case, "ё" as "е", hyphens as spaces
	keys       []string
	population int
}

// The list, largest city first.
var cities = sync.OnceValue(func() []City {
	zr, err := gzip.NewReader(bytes.NewReader(packed))
	if err != nil {
		panic("geo: " + err.Error())
	}
	out := make([]City, 0, 35000)
	lines := bufio.NewScanner(zr)
	for lines.Scan() {
		f := strings.Split(lines.Text(), "\t")
		if len(f) < 5 {
			continue
		}
		population, err := strconv.Atoi(f[4])
		if err != nil {
			continue
		}
		c := City{Name: f[0], NameRu: f[1], Country: f[3], population: max(population, 1)}
		for _, name := range f[:3] {
			if key := fold(name); key != "" {
				c.keys = append(c.keys, key)
			}
		}
		out = append(out, c)
	}
	return out
})

var folder = strings.NewReplacer("ё", "е", "-", " ", "'", "", "’", "", ".", "")

func fold(s string) string {
	return strings.Join(strings.Fields(folder.Replace(strings.ToLower(s))), " ")
}

// Search returns up to limit cities with a word of their name, in either
// language, starting with what was typed. Larger cities first, and a name that
// starts with the typed text counts as a city four times its size: "бер" gives
// Berlin and Bergen before São Bernardo, while "петербург" still gives Saint
// Petersburg before the Petersburg in Virginia.
func Search(typed string, limit int) []City {
	q := fold(typed)
	if q == "" || limit <= 0 {
		return []City{}
	}
	type hit struct {
		city   *City
		weight int
	}
	hits := []hit{}
	all := cities()
	for i := range all {
		c := &all[i]
		weight := 0
		for _, key := range c.keys {
			if strings.HasPrefix(key, q) {
				weight = 4 * c.population
				break
			}
			if strings.Contains(key, " "+q) {
				weight = c.population
			}
		}
		if weight > 0 {
			hits = append(hits, hit{c, weight})
		}
	}
	sort.SliceStable(hits, func(a, b int) bool { return hits[a].weight > hits[b].weight })
	out := []City{}
	seen := map[string]bool{}
	for _, h := range hits {
		// Namesakes in one country read the same in the list; the largest stands for them
		// (in either language: some cities are on record twice under different English names)
		en, ru := h.city.Name+"|"+h.city.Country, h.city.NameRu+"|"+h.city.Country
		if seen[en] || (h.city.NameRu != "" && seen[ru]) {
			continue
		}
		seen[en], seen[ru] = true, true
		if out = append(out, *h.city); len(out) == limit {
			break
		}
	}
	return out
}

// Names are the ways a city is written, when what was typed is exactly a
// city's name: "Москва" → Москва, Moscow. A filter can then find vacancies
// whichever language their location was written in. Empty when it is not one.
func Names(typed string) []string {
	q := fold(typed)
	if q == "" {
		return nil
	}
	for _, c := range cities() {
		for _, key := range c.keys {
			if key == q {
				names := []string{c.Name}
				if c.NameRu != "" {
					names = append(names, c.NameRu)
				}
				return names
			}
		}
	}
	return nil
}
