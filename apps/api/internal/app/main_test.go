package app

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"

	"github.com/anthropics/anthropic-sdk-go/v2/option"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"

	api "github.com/real-ner9/cadry-miniapp/apps/api"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/ai"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/config"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/db"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/storage"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/tg"
)

// These tests run against the dev Postgres and S3 from docker-compose
// (apps/api/.env), like the Node suite did, and skip when they're down.
// Each test uses its own throwaway Telegram ids, so seeded users stay untouched.

var (
	setupOnce sync.Once
	testPool  *pgxpool.Pool
	testCfg   *config.Config
	setupErr  error
)

func sharedDeps(t *testing.T) (*config.Config, *pgxpool.Pool) {
	t.Helper()
	setupOnce.Do(func() {
		_ = godotenv.Load("../../.env")
		testCfg, setupErr = config.Load()
		if setupErr != nil {
			return
		}
		ctx := context.Background()
		if testPool, setupErr = db.Open(ctx, testCfg.DatabaseURL); setupErr != nil {
			return
		}
		setupErr = db.Migrate(ctx, testPool, api.Migrations, "migrations")
	})
	if setupErr != nil {
		if os.Getenv("CI_REQUIRE_DB") != "" {
			t.Fatalf("dev services unavailable: %v", setupErr)
		}
		t.Skipf("dev services unavailable: %v", setupErr)
	}
	return testCfg, testPool
}

// newTestApp builds an App over the dev services. With fakeTelegram the bot
// talks to an in-process Bot API that records every call.
func newTestApp(t *testing.T, telegram *fakeTelegram) *App {
	cfg, pool := sharedDeps(t)
	c := *cfg
	c.ModeratorIDs = append([]string(nil), cfg.ModeratorIDs...)
	if c.WebAppURL == "" {
		c.WebAppURL = "https://cadry.test"
	}
	deps := Deps{
		Config: &c,
		DB:     pool,
		Store:  storage.New(c.S3Endpoint, c.S3Bucket, c.S3AccessKey, c.S3SecretKey),
	}
	if telegram != nil {
		deps.Telegram = &tg.Client{Token: telegram.token, BaseURL: telegram.server.URL, HTTP: telegram.server.Client()}
		deps.Transcriber = telegram.transcriber
		// AI counts as on (it gates transcription, as in production); nothing here reaches Claude
		deps.AI = ai.New("test-key", option.WithBaseURL("http://127.0.0.1:1"), option.WithMaxRetries(0))
	}
	a := New(deps)
	if a.bot != nil {
		a.bot.me = &tg.User{ID: 100, IsBot: true, FirstName: "Test", Username: "cadry_test_bot"}
	}
	if err := a.s3.EnsureBucket(context.Background()); err != nil {
		t.Skipf("s3 unavailable: %v", err)
	}
	return a
}

// ── fake Telegram Bot API ───────────────────────────────────────────────────

type apiCall struct {
	method  string
	payload map[string]any
}

type fakeTelegram struct {
	token       string
	server      *httptest.Server
	mu          sync.Mutex
	calls       []apiCall
	file        []byte
	transcriber *fixedTranscriber
}

type fixedTranscriber struct{ text string }

func (f *fixedTranscriber) Enabled() bool { return true }
func (f *fixedTranscriber) Transcribe(context.Context, []byte, string) (string, bool) {
	return f.text, true
}

func newFakeTelegram(t *testing.T, file []byte) *fakeTelegram {
	f := &fakeTelegram{token: "100:TEST", file: file, transcriber: &fixedTranscriber{text: "I shipped a payments app in React"}}
	f.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// File downloads: /file/bot<token>/<path>
		if strings.HasPrefix(r.URL.Path, "/file/bot"+f.token+"/") {
			w.Header().Set("Content-Type", "video/mp4")
			w.Write(f.file)
			return
		}
		method := r.URL.Path[strings.LastIndexByte(r.URL.Path, '/')+1:]
		payload := map[string]any{}
		if strings.HasPrefix(r.Header.Get("Content-Type"), "multipart/form-data") {
			// An upload (sendPhoto): keep the fields, note the file's name
			r.ParseMultipartForm(8 << 20)
			for k, v := range r.MultipartForm.Value {
				payload[k] = v[0]
			}
			if m, ok := payload["reply_markup"].(string); ok {
				var decoded any
				json.Unmarshal([]byte(m), &decoded)
				payload["reply_markup"] = decoded
			}
			for k, files := range r.MultipartForm.File {
				payload[k] = "upload:" + files[0].Filename
			}
		} else {
			raw, _ := io.ReadAll(r.Body)
			json.Unmarshal(raw, &payload)
		}
		f.mu.Lock()
		f.calls = append(f.calls, apiCall{method, payload})
		f.mu.Unlock()

		var result any = true
		switch method {
		case "getFile":
			id, _ := payload["file_id"].(string)
			result = map[string]any{"file_id": id, "file_unique_id": id, "file_path": "video_notes/" + id + ".mp4"}
		case "sendMessage":
			result = map[string]any{"message_id": 1, "date": 0, "chat": map[string]any{"id": payload["chat_id"], "type": "private"}, "text": ""}
		case "sendPhoto":
			result = map[string]any{"message_id": 2, "date": 0, "chat": map[string]any{"id": 1, "type": "private"},
				"photo": []map[string]any{{"file_id": "small"}, {"file_id": "photo-file-id"}}}
		case "createInvoiceLink":
			result = "https://t.me/$invoice"
		}
		json.NewEncoder(w).Encode(map[string]any{"ok": true, "result": result})
	}))
	t.Cleanup(f.server.Close)
	return f
}

func (f *fakeTelegram) reset() {
	f.mu.Lock()
	f.calls = nil
	f.mu.Unlock()
}

func (f *fakeTelegram) byMethod(method string) []map[string]any {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []map[string]any
	for _, c := range f.calls {
		if c.method == method {
			out = append(out, c.payload)
		}
	}
	return out
}

func (f *fakeTelegram) sent() []map[string]any { return f.byMethod("sendMessage") }

func markup(p map[string]any) string {
	b, _ := json.Marshal(p["reply_markup"])
	return string(b)
}

// ── small DB helpers for tests ──────────────────────────────────────────────

func mustExec(t *testing.T, a *App, sql string, args ...any) {
	t.Helper()
	if _, err := a.db.Exec(context.Background(), sql, args...); err != nil {
		t.Fatalf("%s: %v", sql, err)
	}
}

// createUser inserts a bare user with a Telegram id and returns its id.
func createUser(t *testing.T, a *App, telegramID int64, firstName string, extra map[string]any) string {
	t.Helper()
	id := newID()
	cols := []string{`"id"`, `"telegramId"`, `"tgFirstName"`, `"updatedAt"`}
	args := []any{id, telegramID, firstName, now()}
	for k, v := range extra {
		cols = append(cols, `"`+k+`"`)
		args = append(args, v)
	}
	ph := make([]string, len(args))
	for i := range args {
		ph[i] = "$" + itoa(i+1)
	}
	mustExec(t, a, `INSERT INTO "User" (`+strings.Join(cols, ", ")+`) VALUES (`+strings.Join(ph, ", ")+`)`, args...)
	return id
}

func deleteTelegramUsers(t *testing.T, a *App, ids ...int64) {
	mustExec(t, a, `DELETE FROM "User" WHERE "telegramId" = ANY($1)`, ids)
}
