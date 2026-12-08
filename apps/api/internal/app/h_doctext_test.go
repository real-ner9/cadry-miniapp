package app

import (
	"archive/zip"
	"bytes"
	"strings"
	"testing"
)

func docx(t *testing.T, body string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	w, err := zw.Create("word/document.xml")
	if err != nil {
		t.Fatal(err)
	}
	w.Write([]byte(`<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>` + body + `</w:body></w:document>`))
	zw.Close()
	return buf.Bytes()
}

func TestDocumentTextReadsWordAndPlainText(t *testing.T) {
	word := docx(t, `<w:p><w:r><w:t>Senior Go</w:t></w:r><w:r><w:t xml:space="preserve"> developer</w:t></w:r></w:p><w:p><w:r><w:t>Remote</w:t><w:br/><w:t>Fintech</w:t></w:r></w:p>`)
	text, known := documentText(&uploadedFile{name: "job.docx", data: word})
	if !known || strings.TrimSpace(text) != "Senior Go developer\nRemote\nFintech" {
		t.Fatalf("docx: %q %v", text, known)
	}

	text, known = documentText(&uploadedFile{name: "job.txt", contentType: "text/plain", data: []byte("\xef\xbb\xbfМедиабайер, удалённо")})
	if !known || text != "Медиабайер, удалённо" {
		t.Fatalf("txt: %q %v", text, known)
	}

	for name, data := range map[string][]byte{
		"photo.png": []byte("\x89PNG\r\n"),
		"other.zip": func() []byte {
			var b bytes.Buffer
			zw := zip.NewWriter(&b)
			zw.Create("a.txt")
			zw.Close()
			return b.Bytes()
		}(),
		"bin.txt": {0xff, 0xfe, 0x00},
	} {
		if _, known := documentText(&uploadedFile{name: name, data: data}); known {
			t.Errorf("%s must not be read as a document", name)
		}
	}
}
