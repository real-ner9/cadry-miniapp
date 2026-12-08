// Command api runs the Cadry API: HTTP server, Telegram bot and background jobs.
// It applies pending migrations before it starts serving.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/joho/godotenv"

	api "github.com/real-ner9/cadry-miniapp/apps/api"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/ai"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/alert"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/app"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/config"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/db"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/storage"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/tg"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

func main() {
	// `api healthcheck` is the container's health probe (the image has no shell or curl)
	if len(os.Args) > 1 && os.Args[1] == "healthcheck" {
		os.Exit(healthcheck())
	}
	if err := run(); err != nil {
		slog.Error("fatal", "err", err)
		os.Exit(1)
	}
}

func run() error {
	// apps/api/.env in dev; real environment variables win
	_ = godotenv.Load()

	cfg, err := config.Load()
	if err != nil {
		return err
	}
	botState := "disabled"
	if cfg.BotToken != "" {
		botState = cfg.BotMode
	}
	slog.Info("environment OK", "bot", botState, "unsignedInitData", cfg.AllowUnsignedInitData)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := db.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return fmt.Errorf("database: %w", err)
	}
	defer pool.Close()
	if err := db.Migrate(ctx, pool, api.Migrations, "migrations"); err != nil {
		return err
	}

	deps := app.Deps{
		Config:      cfg,
		DB:          pool,
		Store:       storage.New(cfg.S3Endpoint, cfg.S3Bucket, cfg.S3AccessKey, cfg.S3SecretKey),
		AI:          aiClient(cfg),
		Transcriber: &ai.HTTPTranscriber{APIKey: cfg.TranscribeAPIKey, BaseURL: cfg.TranscribeBaseURL, Model: cfg.TranscribeModel},
	}
	if cfg.BotToken != "" {
		deps.Telegram = tg.New(cfg.BotToken)
		alertErrors(cfg, deps.Telegram)
	}
	a := app.New(deps)
	a.Start(ctx)

	server := &http.Server{
		Addr:              fmt.Sprintf(":%d", cfg.Port),
		Handler:           a.Handler(),
		ReadHeaderTimeout: 10 * time.Second,
	}
	errs := make(chan error, 1)
	go func() {
		slog.Info("API server running", "url", fmt.Sprintf("http://localhost:%d", cfg.Port))
		errs <- server.ListenAndServe()
	}()

	select {
	case err := <-errs:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return server.Shutdown(shutdown)
}

// alertErrors copies every error-level log line to the configured Telegram
// chats through the bot. The recipient must have started the bot once.
func alertErrors(cfg *config.Config, bot *tg.Client) {
	if len(cfg.AlertIDs) == 0 {
		return
	}
	label := "dev"
	if cfg.IsProd {
		label = "production"
	}
	send := func(ctx context.Context, text string) error {
		var failed error
		for _, id := range cfg.AlertIDs {
			chat, err := strconv.ParseInt(id, 10, 64)
			if err != nil {
				continue
			}
			if err := bot.SendMessage(ctx, chat, text, tg.SendOptions{DisableLinkPreview: true}); err != nil {
				failed = err
			}
		}
		return failed
	}
	alert.Install(label, send)
	slog.Info("error alerts on", "recipients", len(cfg.AlertIDs))
}

func healthcheck() int {
	port := os.Getenv("PORT")
	if port == "" {
		port = "3003"
	}
	client := http.Client{Timeout: 5 * time.Second}
	res, err := client.Get("http://127.0.0.1:" + port + "/health")
	if err != nil || res.StatusCode != http.StatusOK {
		return 1
	}
	return 0
}

// aiClient picks who answers AI requests: Claude, or OpenAI with AI_PROVIDER=openai.
func aiClient(cfg *config.Config) *ai.Client {
	if cfg.AIProvider != "openai" {
		return ai.New(cfg.AnthropicAPIKey)
	}
	models := map[types.Plan]string{}
	for i, plan := range []types.Plan{types.PlanFree, types.PlanPro, types.PlanMax} {
		if i < len(cfg.OpenAIModels) {
			models[plan] = strings.TrimSpace(cfg.OpenAIModels[i])
		}
	}
	return ai.NewOpenAI(cfg.OpenAIAPIKey, cfg.OpenAIBaseURL, models)
}
