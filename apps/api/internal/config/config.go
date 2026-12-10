// Package config reads and validates the environment once at startup, so a
// misconfigured process fails before it serves anything.
package config

import (
	"errors"
	"fmt"
	"os"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

type Config struct {
	IsProd     bool
	Port       int
	CorsOrigin string
	JWTSecret  string

	DatabaseURL string

	S3Endpoint  string
	S3Bucket    string
	S3AccessKey string
	S3SecretKey string

	BotToken    string
	BotUsername string
	// Public HTTPS URL of the mini app, used for web_app buttons
	WebAppURL string
	// "polling" or "webhook"
	BotMode       string
	WebhookURL    string
	WebhookSecret string
	// Who answers /paysupport (Telegram requires it for bots that sell digital goods)
	SupportContact string
	// Telegram ids that receive reports and may hide profiles and vacancies
	ModeratorIDs []string
	// AdminIDs are the Telegram ids of the people who run the service (ADMIN_TELEGRAM_IDS)
	AdminIDs []string
	// AlertIDs are the Telegram ids that get error alerts from the bot
	AlertIDs []string

	// Dev only: accept initData without the HMAC check (browser + mocked Telegram)
	AllowUnsignedInitData bool

	AnthropicAPIKey string
	// AIProvider is "anthropic" (default) or "openai"
	AIProvider    string
	OpenAIAPIKey  string
	OpenAIBaseURL string
	// OpenAIModels: free, pro, max; empty entries keep the defaults
	OpenAIModels []string

	TranscribeAPIKey  string
	TranscribeBaseURL string
	TranscribeModel   string
}

var digits = regexp.MustCompile(`^\d+$`)

// Load reads the process environment.
func Load() (*Config, error) {
	get := os.Getenv
	isProd := get("NODE_ENV") == "production" || get("APP_ENV") == "production"

	required := []string{"JWT_SECRET", "S3_ENDPOINT", "S3_BUCKET", "S3_ACCESS_KEY", "S3_SECRET_KEY", "DATABASE_URL"}
	if isProd {
		required = append(required, "TELEGRAM_BOT_TOKEN", "TELEGRAM_BOT_USERNAME", "WEBAPP_URL")
	}
	var missing []string
	for _, k := range required {
		if get(k) == "" {
			missing = append(missing, k)
		}
	}
	if len(missing) > 0 {
		return nil, fmt.Errorf("missing required environment variables: %s", strings.Join(missing, ", "))
	}

	allowUnsigned := get("ALLOW_UNSIGNED_INIT_DATA") == "true"
	if isProd && allowUnsigned {
		return nil, errors.New("ALLOW_UNSIGNED_INIT_DATA must not be enabled in production")
	}
	if get("TELEGRAM_BOT_TOKEN") == "" && !allowUnsigned {
		return nil, errors.New("TELEGRAM_BOT_TOKEN is required unless ALLOW_UNSIGNED_INIT_DATA=true (dev only)")
	}

	botMode := get("TELEGRAM_BOT_MODE")
	if botMode == "" {
		botMode = "polling"
		if isProd {
			botMode = "webhook"
		}
	}
	if botMode != "polling" && botMode != "webhook" {
		return nil, fmt.Errorf(`TELEGRAM_BOT_MODE must be "polling" or "webhook", got %q`, botMode)
	}
	if botMode == "webhook" && get("TELEGRAM_BOT_TOKEN") != "" {
		for _, k := range []string{"TELEGRAM_WEBHOOK_URL", "TELEGRAM_WEBHOOK_SECRET"} {
			if get(k) == "" {
				return nil, fmt.Errorf("%s is required when TELEGRAM_BOT_MODE=webhook", k)
			}
		}
	}

	port, _ := strconv.Atoi(get("PORT"))
	if port == 0 {
		port = 3003
	}

	var moderators []string
	for _, id := range strings.Split(get("MODERATOR_TELEGRAM_IDS"), ",") {
		id = strings.TrimSpace(id)
		if digits.MatchString(id) {
			moderators = append(moderators, id)
		}
	}

	var admins []string
	for _, id := range strings.Split(get("ADMIN_TELEGRAM_IDS"), ",") {
		id = strings.TrimSpace(id)
		if digits.MatchString(id) {
			admins = append(admins, id)
		}
	}

	// Error alerts go to ALERT_TELEGRAM_IDS; production falls back to the
	// moderators so a fresh deployment isn't silent. Dev stays quiet unless asked.
	var alerts []string
	for _, id := range strings.Split(get("ALERT_TELEGRAM_IDS"), ",") {
		id = strings.TrimSpace(id)
		if digits.MatchString(id) {
			alerts = append(alerts, id)
		}
	}
	if len(alerts) == 0 && isProd {
		alerts = moderators
	}

	transcribeKey := get("TRANSCRIBE_API_KEY")
	if transcribeKey == "" {
		transcribeKey = get("OPENAI_API_KEY")
	}

	return &Config{
		IsProd:                isProd,
		Port:                  port,
		CorsOrigin:            or(get("CORS_ORIGIN"), "http://localhost:3002"),
		JWTSecret:             get("JWT_SECRET"),
		DatabaseURL:           get("DATABASE_URL"),
		S3Endpoint:            get("S3_ENDPOINT"),
		S3Bucket:              get("S3_BUCKET"),
		S3AccessKey:           get("S3_ACCESS_KEY"),
		S3SecretKey:           get("S3_SECRET_KEY"),
		BotToken:              get("TELEGRAM_BOT_TOKEN"),
		BotUsername:           get("TELEGRAM_BOT_USERNAME"),
		WebAppURL:             get("WEBAPP_URL"),
		BotMode:               botMode,
		WebhookURL:            get("TELEGRAM_WEBHOOK_URL"),
		WebhookSecret:         get("TELEGRAM_WEBHOOK_SECRET"),
		SupportContact:        or(get("SUPPORT_CONTACT"), "@real_ner9"),
		ModeratorIDs:          moderators,
		AdminIDs:              admins,
		AlertIDs:              alerts,
		AllowUnsignedInitData: allowUnsigned,
		AnthropicAPIKey:       get("ANTHROPIC_API_KEY"),
		AIProvider:            strings.ToLower(or(get("AI_PROVIDER"), "anthropic")),
		OpenAIAPIKey:          get("OPENAI_API_KEY"),
		OpenAIBaseURL:         or(get("OPENAI_BASE_URL"), "https://api.openai.com/v1"),
		OpenAIModels:          strings.Split(get("OPENAI_MODELS"), ","),
		TranscribeAPIKey:      transcribeKey,
		TranscribeBaseURL:     strings.TrimRight(or(get("TRANSCRIBE_BASE_URL"), "https://api.openai.com/v1"), "/"),
		TranscribeModel:       or(get("TRANSCRIBE_MODEL"), "gpt-4o-mini-transcribe"),
	}, nil
}

func or(v, fallback string) string {
	if v == "" {
		return fallback
	}
	return v
}

// IsAdmin reports whether a Telegram id belongs to someone who runs the service.
func (c *Config) IsAdmin(telegramID int64) bool {
	return slices.Contains(c.AdminIDs, strconv.FormatInt(telegramID, 10))
}

// IsModerator reports whether a Telegram id may moderate.
func (c *Config) IsModerator(telegramID int64) bool {
	id := strconv.FormatInt(telegramID, 10)
	for _, m := range c.ModeratorIDs {
		if m == id {
			return true
		}
	}
	return false
}
