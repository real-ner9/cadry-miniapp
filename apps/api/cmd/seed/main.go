// Command seed wipes users, vacancies and the shortlist in the dev database
// and fills them with demo data (seed_data.json). Refuses to run in production.
package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/joho/godotenv"

	api "github.com/real-ner9/cadry-miniapp/apps/api"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/db"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

//go:embed seed_data.json
var seedJSON []byte

type rawUser struct {
	ID           string   `json:"id"`
	Username     string   `json:"username"`
	Email        *string  `json:"email"`
	Name         string   `json:"name"`
	Title        string   `json:"title"`
	Location     string   `json:"location"`
	Skills       []string `json:"skills"`
	TopSkills    []string `json:"topSkills"`
	Experience   int      `json:"experience"`
	Availability string   `json:"availability"`
	Bio          string   `json:"bio"`
	ResumeText   *string  `json:"resumeText"`
	VideoURL     *string  `json:"videoUrl"`
	ThumbnailURL *string  `json:"thumbnailUrl"`
	Onboarded    bool     `json:"onboarded"`
}

type rawVacancy struct {
	ID          string    `json:"id"`
	UserID      string    `json:"userId"`
	Type        string    `json:"type"`
	Title       string    `json:"title"`
	Location    string    `json:"location"`
	Description string    `json:"description"`
	CreatedAt   time.Time `json:"createdAt"`
}

type rawApplication struct {
	VacancyID string    `json:"vacancyId"`
	UserID    string    `json:"userId"`
	CreatedAt time.Time `json:"createdAt"`
}

// Savva is the main dev account: telegramId 1 matches the mocked Telegram user
// the web app uses outside Telegram, and he starts un-onboarded so the
// video-note flow can be exercised end to end.
const savvaID = "savva-main-user-id-000"

var availabilityAliases = map[string]string{"immediately": "immediate", "1week": "2weeks", "2months": "3months"}

func main() {
	_ = godotenv.Load()
	// Fake people with stock videos: never let them into a real database
	if os.Getenv("NODE_ENV") == "production" || os.Getenv("APP_ENV") == "production" {
		fmt.Fprintln(os.Stderr, "Refusing to seed: production environment. The seed wipes users and adds demo profiles.")
		os.Exit(1)
	}
	if err := run(); err != nil {
		slog.Error("seed failed", "err", err)
		os.Exit(1)
	}
}

func run() error {
	var data struct {
		Users        []rawUser        `json:"users"`
		Vacancies    []rawVacancy     `json:"vacancies"`
		Applications []rawApplication `json:"applications"`
	}
	if err := json.Unmarshal(seedJSON, &data); err != nil {
		return err
	}
	ctx := context.Background()
	pool, err := db.Open(ctx, os.Getenv("DATABASE_URL"))
	if err != nil {
		return err
	}
	defer pool.Close()
	if err := db.Migrate(ctx, pool, api.Migrations, "migrations"); err != nil {
		return err
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)

	fmt.Println("Seeding database...")
	for _, table := range []string{"Shortlist", "VacancyApplication", "Vacancy", "User"} {
		if _, err := tx.Exec(ctx, `DELETE FROM "`+table+`"`); err != nil {
			return err
		}
	}

	now := time.Now().UTC()
	for i, u := range data.Users {
		savva := u.ID == savvaID
		first, last := splitName(u.Name)
		verified := !savva && u.VideoURL != nil
		var verifiedAt *time.Time
		var videoURL, videoThumb *string
		var duration *int
		if verified {
			t := time.Date(2026, 4, 1+i%28, 9+i%9, 0, 0, 0, time.UTC)
			d := 25 + (i*7)%35
			verifiedAt, videoURL, videoThumb, duration = &t, u.VideoURL, u.ThumbnailURL, &d
		}
		var consentAt *time.Time
		var consentVersion *string
		// Savva goes through the consent screen like a new user
		if !savva {
			t := time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC)
			v := types.LegalVersion
			consentAt, consentVersion = &t, &v
		}
		telegramID := int64(100_000 + i)
		language := "en"
		if savva {
			telegramID = 1
		}
		if savva || i%3 == 0 {
			language = "ru"
		}
		availability := u.Availability
		if alias, ok := availabilityAliases[availability]; ok {
			availability = alias
		}
		_, err := tx.Exec(ctx, `INSERT INTO "User" ("id", "telegramId", "tgUsername", "tgFirstName", "tgLastName", "tgPhotoUrl", "language",
			"onboarded", "consentAt", "consentVersion", "verifiedAt", "videoNoteUrl", "videoNoteThumbUrl", "videoNoteDuration",
			"name", "email", "title", "bio", "location", "skills", "experience", "availability", "thumbnailUrl", "resumeText", "createdAt", "updatedAt")
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $25)`,
			u.ID, telegramID, u.Username, first, last, u.ThumbnailURL, language,
			!savva && u.Onboarded, consentAt, consentVersion, verifiedAt, videoURL, videoThumb, duration,
			u.Name, u.Email, u.Title, u.Bio, u.Location, uniq(append(append([]string{}, u.TopSkills...), u.Skills...)), u.Experience, availability,
			u.ThumbnailURL, u.ResumeText, now)
		if err != nil {
			return fmt.Errorf("user %s: %w", u.ID, err)
		}
	}
	fmt.Printf("Created %d users\n", len(data.Users))

	for i, v := range data.Vacancies {
		id := v.ID
		if id == "" {
			id = fmt.Sprintf("seed-vacancy-%03d", i)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO "Vacancy" ("id", "userId", "title", "description", "type", "location", "questions", "createdAt")
			VALUES ($1, $2, $3, $4, $5, $6, '{}', $7)`, id, v.UserID, v.Title, v.Description, v.Type, v.Location, v.CreatedAt); err != nil {
			return fmt.Errorf("vacancy %s: %w", id, err)
		}
	}
	fmt.Printf("Created %d vacancies\n", len(data.Vacancies))

	batch := &pgx.Batch{}
	for i, a := range data.Applications {
		batch.Queue(`INSERT INTO "VacancyApplication" ("id", "vacancyId", "userId", "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, $4)`,
			fmt.Sprintf("seed-application-%03d", i), a.VacancyID, a.UserID, a.CreatedAt)
	}
	batch.Queue(`UPDATE "Vacancy" v SET "applicationCount" = (SELECT count(*) FROM "VacancyApplication" a WHERE a."vacancyId" = v."id")`)
	if err := tx.SendBatch(ctx, batch).Close(); err != nil {
		return err
	}
	fmt.Printf("Created %d vacancy applications\n", len(data.Applications))

	// Savva's shortlist: one candidate per stage
	shortlist := []struct {
		candidate, stage string
		note             *string
	}{
		{"a1b2c3d4-e5f6-4a5b-8c9d-0e1f2a3b4c5d", "interview", strp("Strong React + GraphQL. Second round on Thursday.")},
		{"b8c9d0e1-f2a3-4b5c-5d6e-7f8a9b0c1d2e", "contacted", nil},
		{"7f8a9b0c-1d2e-4030-5f6a-b7c8d9e0f1a2", "new", nil},
		{"0a1b2c3d-4e5f-4013-8a9b-c0d1e2f3a4b5", "offer", strp("Offer sent, waiting for reply.")},
		{"2c3d4e5f-6a7b-4015-0c1d-e2f3a4b5c6d7", "rejected", strp("Looking for pure design roles.")},
	}
	for i, s := range shortlist {
		if _, err := tx.Exec(ctx, `INSERT INTO "Shortlist" ("id", "ownerId", "candidateId", "stage", "note", "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, $6)`,
			fmt.Sprintf("seed-shortlist-%d", i), savvaID, s.candidate, s.stage, s.note, now); err != nil {
			return err
		}
	}
	fmt.Printf("Created %d shortlist entries\n", len(shortlist))

	if err := tx.Commit(ctx); err != nil {
		return err
	}
	fmt.Println("Seed complete!")
	return nil
}

func splitName(full string) (string, *string) {
	parts := strings.Fields(full)
	if len(parts) < 2 {
		return full, nil
	}
	last := strings.Join(parts[1:], " ")
	return parts[0], &last
}

func uniq(list []string) []string {
	seen := map[string]bool{}
	out := []string{}
	for _, s := range list {
		k := strings.ToLower(s)
		if !seen[k] {
			seen[k] = true
			out = append(out, s)
		}
	}
	return out
}

func strp(s string) *string { return &s }
