// Command seed refills the dev database with demo data (seed_data.json):
// people, vacancies, applications and the dev account's shortlist. It deletes
// every user except the dev account, which it keeps and makes the owner of the
// demo vacancies. Refuses to run in production.
package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"strconv"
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

// rawProfile is what a person's profile says; the dev account gets one too.
type rawProfile struct {
	Title        string   `json:"title"`
	Location     string   `json:"location"`
	Skills       []string `json:"skills"`
	Experience   int      `json:"experience"`
	Availability string   `json:"availability"`
	Bio          string   `json:"bio"`
}

type rawUser struct {
	rawProfile
	ID           string  `json:"id"`
	Username     string  `json:"username"`
	Name         string  `json:"name"`
	ResumeText   *string `json:"resumeText"`
	VideoURL     *string `json:"videoUrl"`
	ThumbnailURL *string `json:"thumbnailUrl"`
}

type rawVacancy struct {
	ID          string    `json:"id"`
	UserID      string    `json:"userId"`
	Type        string    `json:"type"`
	Title       string    `json:"title"`
	Location    string    `json:"location"`
	Description string    `json:"description"`
	Questions   []string  `json:"questions"`
	CreatedAt   time.Time `json:"createdAt"`
	types.VacancyFacts
}

type rawApplication struct {
	VacancyID string    `json:"vacancyId"`
	UserID    string    `json:"userId"`
	CreatedAt time.Time `json:"createdAt"`
}

type rawShortlist struct {
	CandidateID string  `json:"candidateId"`
	Stage       string  `json:"stage"`
	Note        *string `json:"note"`
}

// devOwner in seed_data.json stands for the dev account, whatever its id is.
const devOwner = "@dev"

// newDevID is the id of a dev account the seed has to create.
const newDevID = "dev-main-user-id-000"

func main() {
	_ = godotenv.Load()
	// Demo people with stock photos: never let them into a real database
	if os.Getenv("NODE_ENV") == "production" || os.Getenv("APP_ENV") == "production" {
		fmt.Fprintln(os.Stderr, "Refusing to seed: production environment. The seed deletes users and adds demo profiles.")
		os.Exit(1)
	}
	if err := run(); err != nil {
		slog.Error("seed failed", "err", err)
		os.Exit(1)
	}
}

// devIdentity is the Telegram account the browser mock, the tests and the seed
// all treat as "me" in dev: DEV_TELEGRAM_ID / _USERNAME / _NAME in .env. Set it
// to your own Telegram account and the dev bot's messages reach you.
func devIdentity() (id int64, username, name string) {
	id, _ = strconv.ParseInt(strings.TrimSpace(os.Getenv("DEV_TELEGRAM_ID")), 10, 64)
	if id <= 0 {
		id = 1
	}
	username = strings.TrimPrefix(strings.TrimSpace(os.Getenv("DEV_TELEGRAM_USERNAME")), "@")
	if username == "" {
		username = "dev_user"
	}
	name = strings.TrimSpace(os.Getenv("DEV_TELEGRAM_NAME"))
	if name == "" {
		name = "Dev"
	}
	return id, username, name
}

func run() error {
	var data struct {
		Dev          rawProfile       `json:"dev"`
		Users        []rawUser        `json:"users"`
		Vacancies    []rawVacancy     `json:"vacancies"`
		Applications []rawApplication `json:"applications"`
		Shortlist    []rawShortlist   `json:"shortlist"`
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
	devTelegramID, devUsername, devName := devIdentity()
	for _, table := range []string{"Shortlist", "VacancyApplication", "Vacancy"} {
		if _, err := tx.Exec(ctx, `DELETE FROM "`+table+`"`); err != nil {
			return err
		}
	}
	// Everyone goes except the dev account: its sign-in, video note, consent and plan stay
	if _, err := tx.Exec(ctx, `DELETE FROM "User" WHERE "telegramId" <> $1`, devTelegramID); err != nil {
		return err
	}

	now := time.Now().UTC().Truncate(time.Millisecond)
	dev := data.Dev
	var devID string
	err = tx.QueryRow(ctx, `UPDATE "User" SET "title" = $2, "bio" = $3, "location" = $4, "skills" = $5, "experience" = $6, "availability" = $7, "updatedAt" = $8
		WHERE "telegramId" = $1 RETURNING "id"`, devTelegramID, dev.Title, dev.Bio, dev.Location, dev.Skills, dev.Experience, dev.Availability, now).Scan(&devID)
	switch {
	case err == pgx.ErrNoRows:
		// A new dev account starts like someone who just opened the app: no
		// consent, no video note, so the whole first-run flow can be walked through
		devID = newDevID
		if _, err := tx.Exec(ctx, `INSERT INTO "User" ("id", "telegramId", "tgUsername", "tgFirstName", "language", "onboarded",
			"name", "title", "bio", "location", "skills", "experience", "availability", "createdAt", "updatedAt")
			VALUES ($1, $2, $3, $4, 'ru', false, $4, $5, $6, $7, $8, $9, $10, $11, $11)`,
			devID, devTelegramID, devUsername, devName, dev.Title, dev.Bio, dev.Location, dev.Skills, dev.Experience, dev.Availability, now); err != nil {
			return fmt.Errorf("dev account: %w", err)
		}
		fmt.Printf("Created the dev account @%s (Telegram id %d)\n", devUsername, devTelegramID)
	case err != nil:
		return fmt.Errorf("dev account: %w", err)
	default:
		fmt.Printf("Kept the dev account (Telegram id %d)\n", devTelegramID)
	}

	consentAt := now.AddDate(0, 0, -90)
	for i, u := range data.Users {
		first, last := splitName(u.Name)
		// Joined some time in the last three months, the newest first in the file
		createdAt := now.Add(-time.Duration(20+i*53) * time.Hour)
		verifiedAt := createdAt.Add(7 * time.Minute)
		// Only a few people have a real clip that matches their photo; the rest
		// show the photo alone instead of somebody else's video
		var videoThumb *string
		var duration *int
		if u.VideoURL != nil {
			d := 25 + (i*7)%35
			videoThumb, duration = u.ThumbnailURL, &d
		}
		_, err := tx.Exec(ctx, `INSERT INTO "User" ("id", "telegramId", "tgUsername", "tgFirstName", "tgLastName", "tgPhotoUrl", "language",
			"onboarded", "consentAt", "consentVersion", "verifiedAt", "videoNoteUrl", "videoNoteThumbUrl", "videoNoteDuration",
			"name", "title", "bio", "location", "skills", "experience", "availability", "thumbnailUrl", "resumeText", "createdAt", "updatedAt")
			VALUES ($1, $2, $3, $4, $5, $6, 'ru', true, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $6, $20, $21, $21)`,
			u.ID, int64(100_001+i), u.Username, first, last, u.ThumbnailURL,
			consentAt, types.LegalVersion, verifiedAt, u.VideoURL, videoThumb, duration,
			u.Name, u.Title, u.Bio, u.Location, u.Skills, u.Experience, u.Availability, u.ResumeText, createdAt)
		if err != nil {
			return fmt.Errorf("user %s: %w", u.ID, err)
		}
	}
	fmt.Printf("Created %d users\n", len(data.Users))

	for i, v := range data.Vacancies {
		id, owner := v.ID, v.UserID
		if id == "" {
			id = fmt.Sprintf("seed-vacancy-%03d", i)
		}
		if owner == devOwner {
			owner = devID
		}
		questions := v.Questions
		if questions == nil {
			questions = []string{}
		}
		// The fixtures state the facts themselves, so the tagger has nothing to read here
		f := v.VacancyFacts.Clean()
		if _, err := tx.Exec(ctx, `INSERT INTO "Vacancy" ("id", "userId", "title", "description", "type", "location", "questions", "createdAt",
				"salaryFrom", "salaryTo", "currency", "format", "grade", "skills", "taggedAt")
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULLIF($9, 0), NULLIF($10, 0), NULLIF($11, ''), NULLIF($12, ''), NULLIF($13, ''), $14, $8)`,
			id, owner, v.Title, v.Description, v.Type, v.Location, questions, v.CreatedAt,
			f.SalaryFrom, f.SalaryTo, f.Currency, f.Format, f.Grade, f.Skills); err != nil {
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

	// The dev account's shortlist: one candidate per stage
	for i, s := range data.Shortlist {
		if _, err := tx.Exec(ctx, `INSERT INTO "Shortlist" ("id", "ownerId", "candidateId", "stage", "note", "createdAt", "updatedAt") VALUES ($1, $2, $3, $4, $5, $6, $6)`,
			fmt.Sprintf("seed-shortlist-%d", i), devID, s.CandidateID, s.Stage, s.Note, now); err != nil {
			return err
		}
	}
	fmt.Printf("Created %d shortlist entries\n", len(data.Shortlist))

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
