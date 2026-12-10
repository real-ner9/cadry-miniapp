// Package app is the Cadry API: HTTP handlers, the Telegram bot and the
// background jobs, over Postgres and an S3 bucket.
package app

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/ai"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/config"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/storage"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/tg"
)

// App holds the dependencies every handler shares.
type App struct {
	cfg         *config.Config
	db          *pgxpool.Pool
	s3          *storage.Store
	ai          *ai.Client // nil when the AI provider has no key
	transcriber ai.Transcriber
	bot         *Bot // nil when the bot is off

	limiters []*limiter
	// Same request over the same inputs reuses Claude's answer
	rankingCache *ttlCache
	aiCache      *ttlCache
	fitCache     *ttlCache // AI pick of vacancies per person
	fitMu        sync.Mutex
	fitRunning   map[string]chan struct{}

	savedSearchMu sync.Mutex
}

// Deps are what New needs; tests swap parts of them.
type Deps struct {
	Config      *config.Config
	DB          *pgxpool.Pool
	Store       *storage.Store
	AI          *ai.Client
	Transcriber ai.Transcriber
	// Telegram is the Bot API client; nil keeps the bot off
	Telegram *tg.Client
}

// New wires the app. The bot is created but not started (see Start).
func New(d Deps) *App {
	a := &App{
		cfg:          d.Config,
		db:           d.DB,
		s3:           d.Store,
		ai:           d.AI,
		transcriber:  d.Transcriber,
		rankingCache: newTTLCache(15*time.Minute, 500),
		aiCache:      newTTLCache(time.Hour, 500),
		fitCache:     newTTLCache(12*time.Hour, 2000),
		fitRunning:   map[string]chan struct{}{},
	}
	isAdmin = a.cfg.IsAdmin
	if d.Telegram != nil {
		a.bot = newBot(a, d.Telegram)
	}
	return a
}

// Start runs the bot and the background jobs until ctx ends.
func (a *App) Start(ctx context.Context) {
	if err := a.s3.EnsureBucket(ctx); err != nil {
		slog.Error("s3 bucket check failed", "err", err)
	}
	if a.bot != nil {
		if err := a.bot.start(ctx); err != nil {
			slog.Error("bot failed to start", "err", err)
		}
	} else {
		slog.Warn("TELEGRAM_BOT_TOKEN not set: bot disabled")
	}
	go a.tagVacancies(ctx)
	go a.every(ctx, time.Hour, func() {
		checked, notified := a.runSavedSearchCheck(ctx)
		slog.Info("saved searches checked", "checked", checked, "notified", notified)
	})
	go a.every(ctx, 5*time.Minute, func() {
		for _, l := range a.limiters {
			l.sweep()
		}
	})
}

func (a *App) every(ctx context.Context, d time.Duration, fn func()) {
	t := time.NewTicker(d)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			fn()
		}
	}
}

// aiEnabled: AI runs when a key is configured. Dev test runs send
// X-Cadry-No-AI so suites stay free and deterministic; ignored outside dev.
func (a *App) aiEnabled(r *http.Request) bool {
	if a.ai == nil {
		return false
	}
	if r != nil && a.cfg.AllowUnsignedInitData && r.Header.Get("X-Cadry-No-AI") == "1" {
		return false
	}
	return true
}

// quiet marks work started by test traffic (X-Cadry-No-AI in dev): the bot
// sends no notifications for it, so test runs don't message the dev account.
type quietKey struct{}

func (a *App) quietIfTest(ctx context.Context, r *http.Request) context.Context {
	if a.cfg.AllowUnsignedInitData && r.Header.Get("X-Cadry-No-AI") == "1" {
		return context.WithValue(ctx, quietKey{}, true)
	}
	return ctx
}

func contextWithUser(r *http.Request, id string) context.Context {
	return context.WithValue(r.Context(), ctxKey{}, id)
}

func isNoRows(err error) bool { return errors.Is(err, pgx.ErrNoRows) }

// background runs follow-up work after the response, detached from the request.
func background(r *http.Request, name string, fn func(ctx context.Context) error) {
	ctx := context.WithoutCancel(r.Context())
	go func() {
		defer func() {
			if p := recover(); p != nil {
				slog.Error(name+" panicked", "panic", p)
			}
		}()
		if err := fn(ctx); err != nil {
			slog.Error(name+" failed", "err", err)
		}
	}()
}

// Handler is the HTTP API.
func (a *App) Handler() http.Handler {
	mux := http.NewServeMux()
	a.routes(mux)
	return a.withCommon(mux)
}
