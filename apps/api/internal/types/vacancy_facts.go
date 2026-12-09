package types

import (
	"slices"
	"strings"
	"unicode/utf8"
)

// maxSalary keeps typos and yearly figures in the wrong currency out of the filters.
const maxSalary = 100_000_000

// Clean drops what is not one of the known values, so whatever a model or a
// client sent ends up as facts the filters can trust.
func (f VacancyFacts) Clean() VacancyFacts {
	if f.SalaryFrom < 0 || f.SalaryFrom > maxSalary {
		f.SalaryFrom = 0
	}
	if f.SalaryTo < 0 || f.SalaryTo > maxSalary {
		f.SalaryTo = 0
	}
	if f.SalaryFrom > 0 && f.SalaryTo > 0 && f.SalaryTo < f.SalaryFrom {
		f.SalaryFrom, f.SalaryTo = f.SalaryTo, f.SalaryFrom
	}
	f.Currency = strings.ToUpper(strings.TrimSpace(f.Currency))
	if !slices.Contains(VacancyCurrencies, f.Currency) || (f.SalaryFrom == 0 && f.SalaryTo == 0) {
		f.Currency = ""
	}
	if f.Currency == "" {
		f.SalaryFrom, f.SalaryTo = 0, 0
	}
	if !slices.Contains(VacancyFormats, f.Format) {
		f.Format = ""
	}
	if !slices.Contains(VacancyGrades, f.Grade) {
		f.Grade = ""
	}
	skills := []string{}
	seen := map[string]bool{}
	for _, s := range f.Skills {
		s = strings.TrimSpace(s)
		key := strings.ToLower(s)
		if s == "" || seen[key] || utf8.RuneCountInString(s) > 40 || len(skills) == MaxVacancySkills {
			continue
		}
		seen[key] = true
		skills = append(skills, s)
	}
	f.Skills = skills
	return f
}

// Empty reports whether the vacancy states none of the facts.
func (f VacancyFacts) Empty() bool {
	return f.SalaryFrom == 0 && f.SalaryTo == 0 && f.Format == "" && f.Grade == "" && len(f.Skills) == 0
}
