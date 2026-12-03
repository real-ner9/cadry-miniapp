package pdftext

import "testing"

func TestClean(t *testing.T) {
	cases := []struct{ name, in, want string }{
		{"page separators and blank runs", "Line 1\n\n\n\n-- 1 of 2 --\n\nLine 2\n-- 2 of 2 --", "Line 1\n\nLine 2"},
		{"icon glyphs and lonely bullets", "\nBuilt a thing\n\nShipped it", "• Built a thing\n• Shipped it"},
		{"nbsp, invisible and trailing spaces", "A B​  \t \nC   D\u0000", "A B\nC D"},
		{"letter-spaced headings", "S U M M A R Y\nI am a dev\nО П Ы Т", "SUMMARY\nI am a dev\nОПЫТ"},
		{"normal text stays", "A B testing\nC D", "A B testing\nC D"},
		{"soft hyphen across lines", "zero-­downtime\nmigra­\ntions", "zero-­downtime\nmigrations"},
		{"PDFium's line-end hyphen marker", "zero\u0002downtime", "zero-downtime"},
	}
	for _, c := range cases {
		if got := Clean(c.in); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}
