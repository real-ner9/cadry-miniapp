// Package alert forwards error-level log records to Telegram, so a failure in
// production reaches a person instead of sitting in the container's output.
package alert

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"strings"
	"sync"
	"time"
)

const (
	// The same message is sent at most once per repeatEvery
	repeatEvery = 10 * time.Minute
	// and no more than hourlyCap alerts go out per hour, whatever they say
	hourlyCap = 20
	maxLength = 1500
)

// Sender delivers one alert text. It must not log through slog: a failed
// alert that logged an error would raise another alert.
type Sender func(ctx context.Context, text string) error

// Handler wraps a slog.Handler and copies ERROR records to a Sender.
type Handler struct {
	slog.Handler
	state *state
	attrs []slog.Attr
}

type state struct {
	send  Sender
	label string
	now   func() time.Time

	mu        sync.Mutex
	last      map[string]time.Time
	hourStart time.Time
	hourCount int
}

// New returns a handler that logs through next and alerts through send.
// label names the deployment in the alert ("production").
func New(next slog.Handler, label string, send Sender) *Handler {
	return &Handler{Handler: next, state: &state{send: send, label: label, now: time.Now, last: map[string]time.Time{}}}
}

// Install makes the alerting handler the process default. It logs to stderr
// through its own text handler: wrapping slog.Default().Handler() and setting
// the result as the default deadlocks on the first record, because Go's
// default handler writes through the log package, which SetDefault points
// back at the new handler.
func Install(label string, send Sender) {
	slog.SetDefault(slog.New(New(slog.NewTextHandler(os.Stderr, nil), label, send)))
}

func (h *Handler) Handle(ctx context.Context, r slog.Record) error {
	if r.Level >= slog.LevelError {
		if text, ok := h.state.admit(h.format(r)); ok {
			go func() {
				c, cancel := context.WithTimeout(context.Background(), 15*time.Second)
				defer cancel()
				if err := h.state.send(c, text); err != nil {
					fmt.Fprintln(os.Stderr, "alert: could not send:", err)
				}
			}()
		}
	}
	return h.Handler.Handle(ctx, r)
}

func (h *Handler) WithAttrs(attrs []slog.Attr) slog.Handler {
	return &Handler{Handler: h.Handler.WithAttrs(attrs), state: h.state, attrs: append(append([]slog.Attr(nil), h.attrs...), attrs...)}
}

func (h *Handler) WithGroup(name string) slog.Handler {
	return &Handler{Handler: h.Handler.WithGroup(name), state: h.state, attrs: h.attrs}
}

// format is the alert text: the message, then its attributes one per line.
func (h *Handler) format(r slog.Record) (key, text string) {
	var b strings.Builder
	fmt.Fprintf(&b, "Cadry API error (%s)\n\n%s", h.state.label, r.Message)
	line := func(a slog.Attr) bool {
		fmt.Fprintf(&b, "\n%s: %v", a.Key, a.Value.Resolve().Any())
		return true
	}
	for _, a := range h.attrs {
		line(a)
	}
	r.Attrs(line)
	text = b.String()
	if len(text) > maxLength {
		text = text[:maxLength] + "…"
	}
	// Repeats are judged by the message alone: the attributes (ids, timings) differ every time
	return r.Message, text
}

// admit applies the repeat window and the hourly cap.
func (s *state) admit(key, text string) (string, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	t := s.now()
	if t.Sub(s.hourStart) >= time.Hour {
		s.hourStart, s.hourCount = t, 0
		for k, at := range s.last {
			if t.Sub(at) >= repeatEvery {
				delete(s.last, k)
			}
		}
	}
	if at, seen := s.last[key]; seen && t.Sub(at) < repeatEvery {
		return "", false
	}
	if s.hourCount >= hourlyCap {
		return "", false
	}
	s.last[key] = t
	s.hourCount++
	if s.hourCount == hourlyCap {
		text += "\n\nHourly alert limit reached; further errors are only in the logs."
	}
	return text, true
}
