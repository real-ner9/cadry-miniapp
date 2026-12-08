package app

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"io"
	"log/slog"
	"net/http"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/pdftext"
)

// A job description is a page or two; this is far more than the model is given.
const maxDocChars = 12000

// POST /api/upload/vacancy-text — the text of a job description file (PDF,
// Word or plain text), for the vacancy writer. Nothing is stored.
func (a *App) handleVacancyText(w http.ResponseWriter, r *http.Request) {
	file, tooBig, err := readUpload(w, r, maxPDFSize)
	if err != nil || tooBig || (file != nil && len(file.data) > maxPDFSize) {
		fail(w, http.StatusBadRequest, "The file must be under 5MB")
		return
	}
	if file == nil {
		fail(w, http.StatusBadRequest, "No file provided")
		return
	}
	text, known := documentText(file)
	if !known {
		fail(w, http.StatusBadRequest, "Send a PDF, a Word document or a text file")
		return
	}
	if text = strings.TrimSpace(text); text == "" {
		// A scan or a picture saved as a PDF: there are no letters to read
		fail(w, http.StatusUnprocessableEntity, "Could not find any text in this file")
		return
	}
	ok(w, map[string]string{"text": prefix(text, maxDocChars)})
}

// documentText picks the reader by what the file is, not by what it is called:
// phones send odd names and content types. known is false for other formats.
func documentText(file *uploadedFile) (text string, known bool) {
	ext := strings.ToLower(filepath.Ext(file.name))
	switch {
	case bytes.HasPrefix(file.data, []byte("%PDF")):
		text, err := pdftext.Extract(file.data, maxDocChars)
		if err != nil {
			slog.Warn("vacancy file: pdf text extraction failed", "err", err)
		}
		return text, true
	case bytes.HasPrefix(file.data, []byte("PK")):
		text, found := docxText(file.data)
		return text, found
	case ext == ".txt" || ext == ".md" || strings.HasPrefix(file.contentType, "text/"):
		if !utf8.Valid(file.data) {
			return "", false
		}
		return string(bytes.TrimPrefix(file.data, []byte("\xef\xbb\xbf"))), true
	}
	return "", false
}

// docxText reads the paragraphs of a Word document. found is false when the
// archive isn't one.
func docxText(data []byte) (text string, found bool) {
	archive, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return "", false
	}
	for _, f := range archive.File {
		if f.Name != "word/document.xml" {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			return "", true
		}
		defer rc.Close()
		// the size in the archive header is not to be trusted
		dec := xml.NewDecoder(io.LimitReader(rc, 20<<20))
		var out strings.Builder
		inText := false
		for out.Len() < maxDocChars*4 {
			tok, err := dec.Token()
			if err != nil {
				break
			}
			switch el := tok.(type) {
			case xml.StartElement:
				switch el.Name.Local {
				case "t":
					inText = true
				case "tab":
					out.WriteByte(' ')
				case "br":
					out.WriteByte('\n')
				}
			case xml.EndElement:
				switch el.Name.Local {
				case "t":
					inText = false
				case "p":
					out.WriteByte('\n')
				}
			case xml.CharData:
				if inText {
					out.Write(el)
				}
			}
		}
		return out.String(), true
	}
	return "", false
}
