package ai

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"strings"
	"time"
)

// Transcriber is speech-to-text for video-note answers. Claude takes no audio,
// so this goes to an OpenAI-compatible transcription endpoint: OpenAI by
// default, Groq by switching TRANSCRIBE_BASE_URL / TRANSCRIBE_MODEL / TRANSCRIBE_API_KEY.
type Transcriber interface {
	Enabled() bool
	// Transcribe returns the text of an mp4 video note, or "", false when off or failed.
	Transcribe(ctx context.Context, video []byte, language string) (string, bool)
}

// HTTPTranscriber calls /audio/transcriptions.
type HTTPTranscriber struct {
	APIKey  string
	BaseURL string
	Model   string
	HTTP    *http.Client
}

func (t *HTTPTranscriber) Enabled() bool { return t != nil && t.APIKey != "" }

func (t *HTTPTranscriber) Transcribe(ctx context.Context, video []byte, language string) (string, bool) {
	if !t.Enabled() {
		return "", false
	}
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	part, err := form.CreatePart(map[string][]string{
		"Content-Disposition": {`form-data; name="file"; filename="answer.mp4"`},
		"Content-Type":        {"video/mp4"},
	})
	if err != nil {
		return "", false
	}
	part.Write(video)
	form.WriteField("model", t.Model)
	// A language hint stops short answers from being "detected" as another language
	form.WriteField("language", language)
	form.WriteField("response_format", "json")
	form.Close()

	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(t.BaseURL, "/")+"/audio/transcriptions", &body)
	if err != nil {
		return "", false
	}
	req.Header.Set("Authorization", "Bearer "+t.APIKey)
	req.Header.Set("Content-Type", form.FormDataContentType())
	client := t.HTTP
	if client == nil {
		client = http.DefaultClient
	}
	res, err := client.Do(req)
	if err != nil {
		slog.Error("transcribe request failed", "err", err)
		return "", false
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		msg, _ := io.ReadAll(io.LimitReader(res.Body, 300))
		slog.Error("transcribe failed", "status", res.StatusCode, "body", string(msg))
		return "", false
	}
	var out struct {
		Text *string `json:"text"`
	}
	if err := json.NewDecoder(res.Body).Decode(&out); err != nil || out.Text == nil {
		slog.Error("transcribe: bad response", "err", fmt.Sprint(err))
		return "", false
	}
	return strings.TrimSpace(*out.Text), true
}
