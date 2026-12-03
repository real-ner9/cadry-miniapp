// Package pdftext pulls plain text out of resume PDFs for display, search and AI.
// It uses PDFium (Chrome's PDF engine) compiled to WebAssembly: no cgo, and
// reading order and font decoding as good as a browser's.
package pdftext

import (
	"fmt"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/klippa-app/go-pdfium"
	"github.com/klippa-app/go-pdfium/requests"
	"github.com/klippa-app/go-pdfium/webassembly"
)

// DefaultMaxChars caps the stored resume text.
const DefaultMaxChars = 20000

var (
	poolOnce sync.Once
	pool     pdfium.Pool
	poolErr  error
)

// instance borrows a PDFium worker; the pool starts on the first resume (compiling the module takes a moment).
func instance() (pdfium.Pdfium, error) {
	poolOnce.Do(func() {
		pool, poolErr = webassembly.Init(webassembly.Config{MinIdle: 0, MaxIdle: 1, MaxTotal: 2})
	})
	if poolErr != nil {
		return nil, poolErr
	}
	return pool.GetInstance(30 * time.Second)
}

// Extract returns the cleaned text of a PDF, at most maxChars characters.
// Scanned PDFs without a text layer give "".
func Extract(data []byte, maxChars int) (string, error) {
	inst, err := instance()
	if err != nil {
		return "", fmt.Errorf("pdfium: %w", err)
	}
	defer inst.Close()

	doc, err := inst.OpenDocument(&requests.OpenDocument{File: &data})
	if err != nil {
		return "", err
	}
	defer inst.FPDF_CloseDocument(&requests.FPDF_CloseDocument{Document: doc.Document})

	count, err := inst.FPDF_GetPageCount(&requests.FPDF_GetPageCount{Document: doc.Document})
	if err != nil {
		return "", err
	}
	pages := make([]string, 0, count.PageCount)
	for i := 0; i < count.PageCount; i++ {
		page, err := inst.GetPageText(&requests.GetPageText{Page: requests.Page{ByIndex: &requests.PageByIndex{Document: doc.Document, Index: i}}})
		if err != nil {
			return "", err
		}
		pages = append(pages, page.Text)
	}
	return truncateRunes(Clean(strings.Join(pages, "\n\n")), maxChars), nil
}

func truncateRunes(s string, n int) string {
	if n <= 0 {
		return s
	}
	r := []rune(s)
	if len(r) <= n {
		return s
	}
	return string(r[:n])
}

var (
	pageSeparator   = regexp.MustCompile(`(?m)^-- \d+ of \d+ --$`)
	privateUse      = regexp.MustCompile(`[\x{E000}-\x{F8FF}]`)
	invisible       = regexp.MustCompile(`[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\x{200B}-\x{200F}\x{FEFF}\x{FFFE}]`)
	softHyphenBreak = regexp.MustCompile("­\n")
	trailingSpace   = regexp.MustCompile(`[ \t]+\n`)
	spaceRuns       = regexp.MustCompile(`[ \t]{2,}`)
	// "S U M M A R Y": letter-spaced section headings (one line only)
	spacedCapsLine = regexp.MustCompile(`(?m)^(?:[A-ZА-ЯЁ][ \t]){2,}[A-ZА-ЯЁ][ \t]*$`)
	blanks         = regexp.MustCompile(`[ \t]+`)
	// a bullet glyph alone on a line belongs to the next line
	lonelyBullet = regexp.MustCompile(`(?m)^[ \t]*•[ \t]*\n[ \t]*`)
	blankRuns    = regexp.MustCompile(`\n{3,}`)
)

// Clean normalizes resume text: icon-font glyphs become bullets, invisible
// characters and page separators go, ragged spacing and line breaks are tidied.
func Clean(raw string) string {
	// PDFium marks a hyphen it took off a line end with U+0002 and joins the
	// lines; in resumes that's mostly a compound ("zero-downtime"), so keep it
	s := strings.ReplaceAll(raw, "\u0002", "-")
	s = pageSeparator.ReplaceAllString(s, "")
	s = privateUse.ReplaceAllString(s, "•")
	s = invisible.ReplaceAllString(s, "")
	s = strings.ReplaceAll(s, " ", " ")
	s = strings.ReplaceAll(s, "\r\n", "\n")
	s = strings.ReplaceAll(s, "\r", "\n")
	s = softHyphenBreak.ReplaceAllString(s, "")
	s = trailingSpace.ReplaceAllString(s, "\n")
	s = spaceRuns.ReplaceAllString(s, " ")
	s = spacedCapsLine.ReplaceAllStringFunc(s, func(m string) string { return blanks.ReplaceAllString(m, "") })
	s = lonelyBullet.ReplaceAllString(s, "• ")
	s = blankRuns.ReplaceAllString(s, "\n\n")
	return strings.TrimSpace(s)
}
