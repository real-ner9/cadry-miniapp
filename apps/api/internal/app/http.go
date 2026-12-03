package app

import (
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// ctxKey carries the signed-in user id through a request.
type ctxKey struct{}

func userID(r *http.Request) string {
	id, _ := r.Context().Value(ctxKey{}).(string)
	return id
}

// writeJSON sends a response body with a status.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func ok(w http.ResponseWriter, data any) {
	writeJSON(w, http.StatusOK, types.Response{Success: true, Data: dataOrNull(data)})
}

func created(w http.ResponseWriter, data any) {
	writeJSON(w, http.StatusCreated, types.Response{Success: true, Data: dataOrNull(data)})
}

// okNull answers { success: true, data: null }.
func okNull(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	io.WriteString(w, `{"success":true,"data":null}`+"\n")
}

func dataOrNull(v any) any { return v }

func fail(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, types.Response{Success: false, Error: msg})
}

func planLimit(w http.ResponseWriter, msg string) {
	writeJSON(w, http.StatusForbidden, types.Response{Success: false, Error: msg, Code: types.PlanLimitError})
}

// readJSON decodes the body into v; false when it isn't valid JSON.
func readJSON(r *http.Request, v any) bool {
	body, err := io.ReadAll(io.LimitReader(r.Body, 2<<20))
	if err != nil {
		return false
	}
	return json.Unmarshal(body, v) == nil
}

// readObject decodes the body as a JSON object; an empty map when it isn't one.
func readObject(r *http.Request) (map[string]any, bool) {
	var m map[string]any
	if !readJSON(r, &m) || m == nil {
		return map[string]any{}, false
	}
	return m, true
}

// field helpers for loosely typed bodies (TypeScript did `typeof x === "string"`)
func strField(m map[string]any, k string) (string, bool) {
	s, ok := m[k].(string)
	return s, ok
}

// queryInt is Number(q) || def, like the Node routes.
func queryInt(r *http.Request, name string, def int) int {
	v := r.URL.Query().Get(name)
	if v == "" {
		return def
	}
	f, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
	if err != nil || f == 0 || f != f {
		return def
	}
	return int(f)
}

// ── middleware ──────────────────────────────────────────────────────────────

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (s *statusRecorder) WriteHeader(code int) {
	s.status = code
	s.ResponseWriter.WriteHeader(code)
}

func (s *statusRecorder) Unwrap() http.ResponseWriter { return s.ResponseWriter }

func (a *App) withCommon(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		h := w.Header()

		// CORS for the configured web origin
		h.Set("Access-Control-Allow-Origin", a.cfg.CorsOrigin)
		h.Set("Access-Control-Allow-Credentials", "true")
		h.Add("Vary", "Origin")
		if r.Method == http.MethodOptions {
			h.Set("Access-Control-Allow-Methods", "GET,HEAD,PUT,POST,DELETE,PATCH")
			if req := r.Header.Get("Access-Control-Request-Headers"); req != "" {
				h.Set("Access-Control-Allow-Headers", req)
				h.Add("Vary", "Access-Control-Request-Headers")
			}
			w.WriteHeader(http.StatusNoContent)
			return
		}

		// Security headers
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "DENY")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		if a.cfg.IsProd {
			h.Set("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
		}

		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		defer func() {
			if p := recover(); p != nil {
				if p == http.ErrAbortHandler {
					panic(p)
				}
				slog.Error("unhandled error", "method", r.Method, "path", r.URL.Path, "panic", p)
				fail(rec, http.StatusInternalServerError, "Internal server error")
			}
			slog.Info("request", "method", r.Method, "path", r.URL.Path, "status", rec.status, "ms", time.Since(start).Milliseconds())
		}()
		next.ServeHTTP(rec, r)
	})
}

// auth requires a valid Bearer token.
func (a *App) auth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		header := r.Header.Get("Authorization")
		if !strings.HasPrefix(header, "Bearer ") {
			fail(w, http.StatusUnauthorized, "Unauthorized")
			return
		}
		id, err := a.verifyToken(header[7:])
		if err != nil {
			fail(w, http.StatusUnauthorized, "Invalid token")
			return
		}
		next(w, r.WithContext(contextWithUser(r, id)))
	}
}

// optionalUserID is the viewer from an optional Authorization header; "" when absent or invalid.
func (a *App) optionalUserID(r *http.Request) string {
	header := r.Header.Get("Authorization")
	if !strings.HasPrefix(header, "Bearer ") {
		return ""
	}
	id, err := a.verifyToken(header[7:])
	if err != nil {
		return ""
	}
	return id
}

// ── rate limiting ───────────────────────────────────────────────────────────

// limiter is an in-memory fixed-window counter, one per route.
type limiter struct {
	mu      sync.Mutex
	window  time.Duration
	max     int
	key     func(*http.Request) string
	entries map[string]*limitEntry
}

type limitEntry struct {
	count   int
	resetAt time.Time
}

func clientIP(r *http.Request) string {
	if f := r.Header.Get("X-Forwarded-For"); f != "" {
		if first := strings.TrimSpace(strings.Split(f, ",")[0]); first != "" {
			return first
		}
	}
	if ip := r.Header.Get("X-Real-Ip"); ip != "" {
		return ip
	}
	return "unknown"
}

func (a *App) newLimiter(window time.Duration, max int, key func(*http.Request) string) *limiter {
	if key == nil {
		key = clientIP
	}
	l := &limiter{window: window, max: max, key: key, entries: map[string]*limitEntry{}}
	a.limiters = append(a.limiters, l)
	return l
}

func (l *limiter) wrap(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		k := l.key(r)
		t := time.Now()
		l.mu.Lock()
		e := l.entries[k]
		if e == nil || e.resetAt.Before(t) {
			l.entries[k] = &limitEntry{count: 1, resetAt: t.Add(l.window)}
			l.mu.Unlock()
			next(w, r)
			return
		}
		if e.count >= l.max {
			retry := int(e.resetAt.Sub(t).Seconds() + 0.999)
			l.mu.Unlock()
			w.Header().Set("Retry-After", strconv.Itoa(retry))
			fail(w, http.StatusTooManyRequests, "Too many requests. Please try again later.")
			return
		}
		e.count++
		l.mu.Unlock()
		next(w, r)
	}
}

func (l *limiter) sweep() {
	t := time.Now()
	l.mu.Lock()
	for k, e := range l.entries {
		if e.resetAt.Before(t) {
			delete(l.entries, k)
		}
	}
	l.mu.Unlock()
}
