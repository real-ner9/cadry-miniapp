package alert

import (
	"context"
	"io"
	"log/slog"
	"strings"
	"testing"
	"time"
)

func TestErrorsAreForwardedOncePerWindow(t *testing.T) {
	sent := make(chan string, 100)
	h := New(slog.NewTextHandler(io.Discard, nil), "test", func(_ context.Context, text string) error {
		sent <- text
		return nil
	})
	clock := time.Date(2026, 12, 8, 10, 0, 0, 0, time.UTC)
	h.state.now = func() time.Time { return clock }
	log := slog.New(h)

	log.Info("request", "path", "/x")
	log.Warn("slow")
	log.Error("AI match error", "err", "boom", "user", "u1")
	log.Error("AI match error", "err", "boom", "user", "u2")

	select {
	case text := <-sent:
		if !strings.Contains(text, "(test)") || !strings.Contains(text, "AI match error") || !strings.Contains(text, "err: boom") {
			t.Fatalf("text = %q", text)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("no alert")
	}
	select {
	case text := <-sent:
		t.Fatalf("a repeat inside the window was sent: %q", text)
	case <-time.After(100 * time.Millisecond):
	}

	// after the window the same error alerts again
	clock = clock.Add(repeatEvery + time.Second)
	log.Error("AI match error", "err", "boom")
	select {
	case <-sent:
	case <-time.After(2 * time.Second):
		t.Fatal("no alert after the window")
	}
}

func TestHourlyCap(t *testing.T) {
	sent := make(chan string, 100)
	h := New(slog.NewTextHandler(io.Discard, nil), "test", func(_ context.Context, text string) error {
		sent <- text
		return nil
	})
	log := slog.New(h).With("component", "bot")
	for i := 0; i < hourlyCap+10; i++ {
		log.Error("error " + string(rune('a'+i)))
	}
	time.Sleep(200 * time.Millisecond)
	if len(sent) != hourlyCap {
		t.Fatalf("sent %d alerts, want %d", len(sent), hourlyCap)
	}
	last := ""
	for len(sent) > 0 {
		text := <-sent
		if !strings.Contains(text, "component: bot") {
			t.Fatalf("attributes from With are missing: %q", text)
		}
		if strings.Contains(text, "limit reached") {
			last = text
		}
	}
	if last == "" {
		t.Fatal("the last alert doesn't say the limit was reached")
	}
}
