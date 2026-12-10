package app

import (
	"context"
	"errors"
	"math"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/search"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// userRow is a "User" row.
type userRow struct {
	ID                string
	TelegramID        int64
	TgUsername        *string
	TgFirstName       string
	TgLastName        *string
	TgPhotoURL        *string
	Language          string
	LanguageManual    bool
	Onboarded         bool
	VerifiedAt        *time.Time
	ConsentAt         *time.Time
	ConsentVersion    *string
	HiddenAt          *time.Time
	VideoNoteURL      *string
	VideoNoteThumbURL *string
	VideoNoteDuration *int
	Name              *string
	Email             *string
	Title             string
	Bio               string
	Location          string
	Skills            []string
	Experience        int
	Availability      string
	ThumbnailURL      *string
	ResumeURL         *string
	ResumeText        *string
	Plan              string
	PlanUntil         *time.Time
	CreatedAt         time.Time
	UpdatedAt         time.Time
}

const userColumns = `u."id", u."telegramId", u."tgUsername", u."tgFirstName", u."tgLastName", u."tgPhotoUrl",
	u."language", u."languageManual", u."onboarded", u."verifiedAt", u."consentAt", u."consentVersion", u."hiddenAt",
	u."videoNoteUrl", u."videoNoteThumbUrl", u."videoNoteDuration", u."name", u."email", u."title", u."bio",
	u."location", u."skills", u."experience", u."availability", u."thumbnailUrl", u."resumeUrl", u."resumeText",
	u."plan", u."planUntil", u."createdAt", u."updatedAt"`

// userScanTargets are the Scan destinations for userColumns, in order.
func userScanTargets(u *userRow) []any {
	return []any{&u.ID, &u.TelegramID, &u.TgUsername, &u.TgFirstName, &u.TgLastName, &u.TgPhotoURL,
		&u.Language, &u.LanguageManual, &u.Onboarded, &u.VerifiedAt, &u.ConsentAt, &u.ConsentVersion, &u.HiddenAt,
		&u.VideoNoteURL, &u.VideoNoteThumbURL, &u.VideoNoteDuration, &u.Name, &u.Email, &u.Title, &u.Bio,
		&u.Location, &u.Skills, &u.Experience, &u.Availability, &u.ThumbnailURL, &u.ResumeURL, &u.ResumeText,
		&u.Plan, &u.PlanUntil, &u.CreatedAt, &u.UpdatedAt}
}

func scanUser(row pgx.Row) (*userRow, error) {
	var u userRow
	if err := row.Scan(userScanTargets(&u)...); err != nil {
		return nil, err
	}
	if u.Skills == nil {
		u.Skills = []string{}
	}
	return &u, nil
}

func scanUsers(rows pgx.Rows) ([]*userRow, error) {
	defer rows.Close()
	out := []*userRow{}
	for rows.Next() {
		u, err := scanUser(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, u)
	}
	return out, rows.Err()
}

// q is a query runner: the pool or a transaction.
type q interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

// findUser loads one user by id; nil when missing.
func findUser(ctx context.Context, db q, id string) (*userRow, error) {
	u, err := scanUser(db.QueryRow(ctx, `SELECT `+userColumns+` FROM "User" u WHERE u."id" = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return u, err
}

func findUserByTelegram(ctx context.Context, db q, telegramID int64) (*userRow, error) {
	u, err := scanUser(db.QueryRow(ctx, `SELECT `+userColumns+` FROM "User" u WHERE u."telegramId" = $1`, telegramID))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return u, err
}

// visibleUserSQL is the condition for users that may appear in search, lists and public profiles.
const visibleUserSQL = `u."onboarded" = true AND u."hiddenAt" IS NULL`

// lang is the user's language as "ru" or "en".
func lang(code string) string {
	if code == "ru" {
		return "ru"
	}
	return "en"
}

// normalizeLanguage maps a Telegram language_code to "ru" or "en".
func normalizeLanguage(code string) string {
	if strings.HasPrefix(strings.ToLower(code), "ru") {
		return "ru"
	}
	return "en"
}

// isAdmin says whether a Telegram id runs the service; New points it at the configuration.
var isAdmin = func(int64) bool { return false }

type userOpts struct {
	// private includes fields only the owner sees (email, consent)
	private bool
	// stage is the viewer's shortlist stage; set=false leaves the field out
	stage    *string
	stageSet bool
}

func withStage(stage *string) userOpts { return userOpts{stage: stage, stageSet: true} }

// toUser converts a row to the API's User. telegramId goes out as a string.
// The Telegram username goes out only on one's own profile; for anyone else
// the handler adds it when contacts are open (openContacts).
func toUser(u *userRow, o userOpts) types.User {
	out := types.User{
		ID:                u.ID,
		TgUsername:        nil,
		TgFirstName:       u.TgFirstName,
		TgLastName:        u.TgLastName,
		TgPhotoURL:        u.TgPhotoURL,
		Language:          lang(u.Language),
		Onboarded:         u.Onboarded,
		VerifiedAt:        types.ISOPtr(u.VerifiedAt),
		VideoNoteURL:      u.VideoNoteURL,
		VideoNoteThumbURL: u.VideoNoteThumbURL,
		VideoNoteDuration: u.VideoNoteDuration,
		Name:              u.Name,
		Title:             u.Title,
		Bio:               u.Bio,
		Location:          u.Location,
		Skills:            u.Skills,
		Experience:        u.Experience,
		Availability:      u.Availability,
		ThumbnailURL:      u.ThumbnailURL,
		ResumeURL:         u.ResumeURL,
		ResumeText:        u.ResumeText,
		CreatedAt:         types.ISO(u.CreatedAt),
		UpdatedAt:         types.ISO(u.UpdatedAt),
	}
	if out.Availability == "" {
		out.Availability = "immediate"
	}
	if o.private {
		// the numeric id opens a chat as well as the username does, so it is private too
		out.TelegramID = strconv.FormatInt(u.TelegramID, 10)
		out.TgUsername = u.TgUsername
		out.Email = types.OptPtr(u.Email)
		out.ConsentVersion = types.OptPtr(u.ConsentVersion)
		out.IsAdmin = isAdmin(u.TelegramID)
	}
	if o.stageSet {
		out.Shortlist = stageRef(o.stage)
	}
	return out
}

func stageRef(stage *string) types.Opt[types.StageRef] {
	if stage == nil {
		return types.Null[types.StageRef]()
	}
	return types.Some(types.StageRef{Stage: *stage})
}

// summaryRow holds the columns a list row needs.
type summaryRow struct {
	ID                string
	TgUsername        *string
	Name              *string
	Title             string
	ThumbnailURL      *string
	VideoNoteThumbURL *string
	Location          string
	Skills            []string
}

const summaryColumns = `u."id", u."tgUsername", u."name", u."title", u."thumbnailUrl", u."videoNoteThumbUrl", u."location", u."skills"`

func (s *summaryRow) scanTargets() []any {
	return []any{&s.ID, &s.TgUsername, &s.Name, &s.Title, &s.ThumbnailURL, &s.VideoNoteThumbURL, &s.Location, &s.Skills}
}

func toSummary(s *summaryRow) types.UserSummary {
	skills := s.Skills
	if skills == nil {
		skills = []string{}
	}
	return types.UserSummary{
		ID: s.ID, Name: s.Name, Title: s.Title,
		ThumbnailURL: s.ThumbnailURL, VideoNoteThumbURL: s.VideoNoteThumbURL, Location: s.Location, Skills: skills,
	}
}

// candidate is the keyword scorer's view of a user.
func candidate(u *types.User) search.Candidate {
	return search.Candidate{ID: u.ID, Skills: u.Skills, Title: u.Title, Location: u.Location, Bio: u.Bio, Experience: u.Experience, Availability: u.Availability}
}

// ── profile fields ──────────────────────────────────────────────────────────

var availabilityValues = map[string]bool{"immediate": true, "2weeks": true, "1month": true, "3months": true, "not-looking": true}

const maxSkills = 20

// profileUpdate is the whitelisted, normalized set of editable fields.
type profileUpdate struct {
	name, title, location, bio, availability *string
	email, thumbnailURL                      **string // set to nil pointer value = clear
	experience                               *int
	skills                                   []string
	skillsSet                                bool
}

// pickProfileFields whitelists editable profile fields from a request body.
// Shared by PUT /api/me/profile and POST /api/onboarding/complete.
func pickProfileFields(body map[string]any) profileUpdate {
	var p profileUpdate
	if s, ok := body["name"].(string); ok {
		p.name = strp(cut(s, 80))
	}
	if v, present := body["email"]; present {
		if v == nil {
			var none *string
			p.email = &none
		} else if s, ok := v.(string); ok {
			e := cut(s, 120)
			var val *string
			if e != "" {
				val = &e
			}
			p.email = &val
		}
	}
	if s, ok := body["title"].(string); ok {
		p.title = strp(cut(s, 80))
	}
	if s, ok := body["location"].(string); ok {
		p.location = strp(cut(s, 80))
	}
	if s, ok := body["bio"].(string); ok {
		p.bio = strp(cut(s, 1000))
	}
	if f, ok := body["experience"].(float64); ok && !math.IsInf(f, 0) && !math.IsNaN(f) {
		n := int(math.Max(0, math.Min(50, math.Floor(f+0.5))))
		p.experience = &n
	}
	if s, ok := body["availability"].(string); ok && availabilityValues[s] {
		p.availability = &s
	}
	if list, ok := body["skills"].([]any); ok {
		p.skillsSet = true
		p.skills = []string{}
		seen := map[string]bool{}
		for _, item := range list {
			s, ok := item.(string)
			if !ok {
				continue
			}
			v := cut(s, 40)
			k := strings.ToLower(v)
			if v == "" || seen[k] {
				continue
			}
			seen[k] = true
			p.skills = append(p.skills, v)
			if len(p.skills) >= maxSkills {
				break
			}
		}
	}
	if v, present := body["thumbnailUrl"]; present {
		if v == nil {
			var none *string
			p.thumbnailURL = &none
		} else if s, ok := v.(string); ok {
			val := &s
			p.thumbnailURL = &val
		}
	}
	return p
}

// setClause builds the SET part of an UPDATE "User" for the given fields.
type setter struct {
	cols []string
	args []any
}

func (s *setter) set(col string, v any) {
	s.args = append(s.args, v)
	s.cols = append(s.cols, `"`+col+`" = $`+strconv.Itoa(len(s.args)))
}

func (p profileUpdate) apply(s *setter) {
	if p.name != nil {
		s.set("name", *p.name)
	}
	if p.email != nil {
		s.set("email", *p.email)
	}
	if p.title != nil {
		s.set("title", *p.title)
	}
	if p.location != nil {
		s.set("location", *p.location)
	}
	if p.bio != nil {
		s.set("bio", *p.bio)
	}
	if p.experience != nil {
		s.set("experience", *p.experience)
	}
	if p.availability != nil {
		s.set("availability", *p.availability)
	}
	if p.skillsSet {
		s.set("skills", p.skills)
	}
	if p.thumbnailURL != nil {
		s.set("thumbnailUrl", *p.thumbnailURL)
	}
}

// updateUser applies the setter to one user (bumping updatedAt, like Prisma's
// @updatedAt) and returns the fresh row; nil when the user is gone.
func updateUser(ctx context.Context, db q, id string, s *setter) (*userRow, error) {
	s.set("updatedAt", now())
	s.args = append(s.args, id)
	sql := `UPDATE "User" u SET ` + strings.Join(s.cols, ", ") + ` WHERE u."id" = $` + strconv.Itoa(len(s.args)) + ` RETURNING ` + userColumns
	u, err := scanUser(db.QueryRow(ctx, sql, s.args...))
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return u, err
}

// tgProfile is the Telegram account data we keep, from initData's user or a bot update's from.
type tgProfile struct {
	ID           int64
	FirstName    string
	LastName     *string
	Username     *string
	LanguageCode string
	// Only initData carries a photo; nil leaves the stored one alone
	PhotoURL *string
}

// upsertTelegramUser finds the user by Telegram id and refreshes their
// Telegram snapshot, or creates them.
func (a *App) upsertTelegramUser(ctx context.Context, tg tgProfile) (*userRow, error) {
	language := normalizeLanguage(tg.LanguageCode)
	existing, err := findUserByTelegram(ctx, a.db, tg.ID)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		s := &setter{}
		s.set("tgUsername", tg.Username)
		s.set("tgFirstName", tg.FirstName)
		s.set("tgLastName", tg.LastName)
		if tg.PhotoURL != nil {
			s.set("tgPhotoUrl", *tg.PhotoURL)
		}
		if !existing.LanguageManual {
			s.set("language", language)
		}
		return updateUser(ctx, a.db, existing.ID, s)
	}

	name := tg.FirstName
	if tg.LastName != nil && *tg.LastName != "" {
		name += " " + *tg.LastName
	}
	t := now()
	return scanUser(a.db.QueryRow(ctx, `INSERT INTO "User" AS u ("id", "telegramId", "tgUsername", "tgFirstName", "tgLastName", "tgPhotoUrl",
		"language", "name", "thumbnailUrl", "skills", "createdAt", "updatedAt")
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $6, '{}', $9, $9)
		ON CONFLICT ("telegramId") DO UPDATE SET "tgFirstName" = EXCLUDED."tgFirstName", "updatedAt" = EXCLUDED."updatedAt"
		RETURNING `+userColumns,
		newID(), tg.ID, tg.Username, tg.FirstName, tg.LastName, tg.PhotoURL, language, name, t))
}
