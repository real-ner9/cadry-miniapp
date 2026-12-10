package app

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/storage"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/types"
)

// ── plans ───────────────────────────────────────────────────────────────────

const planPeriodDays = 30

// effectivePlan is the plan in effect now: a paid plan lapses to free once planUntil passes.
func effectivePlan(plan string, until *time.Time) types.Plan {
	if (plan == "pro" || plan == "max") && until != nil && until.After(time.Now()) {
		return types.Plan(plan)
	}
	return types.PlanFree
}

func (a *App) userPlan(ctx context.Context, userID string) types.Plan {
	if userID == "" {
		return types.PlanFree
	}
	var plan string
	var until *time.Time
	if err := a.db.QueryRow(ctx, `SELECT "plan", "planUntil" FROM "User" WHERE "id" = $1`, userID).Scan(&plan, &until); err != nil {
		return types.PlanFree
	}
	return effectivePlan(plan, until)
}

// aiViewer is the plan and language every AI feature needs together.
func (a *App) aiViewer(ctx context.Context, userID string) (types.Plan, string) {
	var plan, language string
	var until *time.Time
	if err := a.db.QueryRow(ctx, `SELECT "plan", "planUntil", "language" FROM "User" WHERE "id" = $1`, userID).Scan(&plan, &until, &language); err != nil {
		return types.PlanFree, "en"
	}
	return effectivePlan(plan, until), lang(language)
}

func utcDay() time.Time {
	t := time.Now().UTC()
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

// consumeAiUsage counts one metered AI action against today's cap. It returns
// false (and counts nothing) at the cap: the check and the increment are one
// statement, so parallel requests can't overshoot.
func (a *App) consumeAiUsage(ctx context.Context, userID string, kind types.AiUsageKind, plan types.Plan) (bool, error) {
	limit := types.Limits[plan].Daily.Get(kind)
	if limit <= 0 {
		return false, nil
	}
	rows, err := a.db.Query(ctx, `INSERT INTO "AiUsage" ("userId", "day", "kind", "count")
		VALUES ($1, $2, $3, 1)
		ON CONFLICT ("userId", "day", "kind")
		DO UPDATE SET "count" = "AiUsage"."count" + 1
		WHERE "AiUsage"."count" < $4
		RETURNING "count"`, userID, utcDay(), string(kind), limit)
	if err != nil {
		return false, err
	}
	defer rows.Close()
	got := rows.Next()
	return got, rows.Err()
}

// refundAiUsage gives back a counted action whose AI call failed.
func (a *App) refundAiUsage(ctx context.Context, userID string, kind types.AiUsageKind) {
	_, err := a.db.Exec(ctx, `UPDATE "AiUsage" SET "count" = "count" - 1 WHERE "userId" = $1 AND "day" = $2 AND "kind" = $3 AND "count" > 0`,
		userID, utcDay(), string(kind))
	if err != nil {
		slog.Error("refund ai usage", "err", err)
	}
}

func (a *App) aiUsageToday(ctx context.Context, userID string) (map[types.AiUsageKind]int, error) {
	usage := map[types.AiUsageKind]int{}
	for _, k := range types.UsageKinds {
		usage[k] = 0
	}
	rows, err := a.db.Query(ctx, `SELECT "kind", "count" FROM "AiUsage" WHERE "userId" = $1 AND "day" = $2`, userID, utcDay())
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var kind string
		var n int
		if err := rows.Scan(&kind, &n); err != nil {
			return nil, err
		}
		if _, known := usage[types.AiUsageKind(kind)]; known {
			usage[types.AiUsageKind(kind)] = n
		}
	}
	return usage, rows.Err()
}

func (a *App) count(ctx context.Context, sql string, args ...any) (int, error) {
	var n int
	err := a.db.QueryRow(ctx, sql, args...).Scan(&n)
	return n, err
}

// ── shortlist ───────────────────────────────────────────────────────────────

// shortlistStages maps candidateId → stage for what ownerId has saved among candidateIDs.
func (a *App) shortlistStages(ctx context.Context, ownerID string, candidateIDs []string) (map[string]string, error) {
	out := map[string]string{}
	if ownerID == "" || len(candidateIDs) == 0 {
		return out, nil
	}
	rows, err := a.db.Query(ctx, `SELECT "candidateId", "stage" FROM "Shortlist" WHERE "ownerId" = $1 AND "candidateId" = ANY($2)`, ownerID, candidateIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id, stage string
		if err := rows.Scan(&id, &stage); err != nil {
			return nil, err
		}
		out[id] = stage
	}
	return out, rows.Err()
}

func stageOf(stages map[string]string, id string) *string {
	if s, ok := stages[id]; ok {
		return &s
	}
	return nil
}

// ── moderation ──────────────────────────────────────────────────────────────

// autoHideReports is how many distinct open reports hide a target until a moderator decides.
const autoHideReports = 3

type reportResult struct {
	ok          bool
	err         string // "not_found" | "self"
	openReports int
	autoHidden  bool
	created     bool
}

// reportTargetOwner is the owner of a report target, "" when it doesn't exist.
func (a *App) reportTargetOwner(ctx context.Context, targetType, id string) (string, error) {
	var owner string
	var err error
	if targetType == "user" {
		err = a.db.QueryRow(ctx, `SELECT "id" FROM "User" WHERE "id" = $1`, id).Scan(&owner)
	} else {
		err = a.db.QueryRow(ctx, `SELECT "userId" FROM "Vacancy" WHERE "id" = $1`, id).Scan(&owner)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return owner, err
}

// fileReport stores a report (one per reporter and target) and hides the
// target once autoHideReports different people have open reports about it.
func (a *App) fileReport(ctx context.Context, reporterID, targetType, targetID, reason string, comment *string) (reportResult, error) {
	owner, err := a.reportTargetOwner(ctx, targetType, targetID)
	if err != nil {
		return reportResult{}, err
	}
	if owner == "" {
		return reportResult{err: "not_found"}, nil
	}
	if owner == reporterID {
		return reportResult{err: "self"}, nil
	}

	var resolvedAt *time.Time
	err = a.db.QueryRow(ctx, `SELECT "resolvedAt" FROM "Report" WHERE "reporterId" = $1 AND "targetType" = $2 AND "targetId" = $3`,
		reporterID, targetType, targetID).Scan(&resolvedAt)
	exists := err == nil
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return reportResult{}, err
	}
	fresh := !exists || resolvedAt != nil
	if fresh {
		_, err = a.db.Exec(ctx, `INSERT INTO "Report" ("id", "reporterId", "targetType", "targetId", "reason", "comment", "createdAt")
			VALUES ($1, $2, $3, $4, $5, $6, $7)
			ON CONFLICT ("reporterId", "targetType", "targetId")
			DO UPDATE SET "reason" = EXCLUDED."reason", "comment" = EXCLUDED."comment", "resolvedAt" = NULL, "createdAt" = EXCLUDED."createdAt"`,
			newID(), reporterID, targetType, targetID, reason, comment, now())
		if err != nil {
			return reportResult{}, err
		}
	}

	open, err := a.count(ctx, `SELECT count(*) FROM "Report" WHERE "targetType" = $1 AND "targetId" = $2 AND "resolvedAt" IS NULL`, targetType, targetID)
	if err != nil {
		return reportResult{}, err
	}
	autoHidden := false
	if open >= autoHideReports {
		if autoHidden, err = a.setHidden(ctx, targetType, targetID, true); err != nil {
			return reportResult{}, err
		}
	}
	return reportResult{ok: true, openReports: open, autoHidden: autoHidden, created: fresh}, nil
}

// setHidden hides or restores a target; true when its state actually changed.
func (a *App) setHidden(ctx context.Context, targetType, id string, hidden bool) (bool, error) {
	var sql string
	args := []any{id, now()}
	switch {
	case targetType == "user" && hidden:
		sql = `UPDATE "User" SET "hiddenAt" = $2, "updatedAt" = $2 WHERE "id" = $1 AND "hiddenAt" IS NULL`
	case targetType == "user":
		sql = `UPDATE "User" SET "hiddenAt" = NULL, "updatedAt" = $2 WHERE "id" = $1 AND "hiddenAt" IS NOT NULL`
	case hidden:
		sql = `UPDATE "Vacancy" SET "hiddenAt" = $2 WHERE "id" = $1 AND "hiddenAt" IS NULL`
	default:
		sql, args = `UPDATE "Vacancy" SET "hiddenAt" = NULL WHERE "id" = $1 AND "hiddenAt" IS NOT NULL`, args[:1]
	}
	tag, err := a.db.Exec(ctx, sql, args...)
	return tag.RowsAffected() > 0, err
}

// resolveReports is a moderator's decision: close the open reports and hide or keep the target.
func (a *App) resolveReports(ctx context.Context, targetType, id string, hide bool) (bool, error) {
	if _, err := a.db.Exec(ctx, `UPDATE "Report" SET "resolvedAt" = $3 WHERE "targetType" = $1 AND "targetId" = $2 AND "resolvedAt" IS NULL`,
		targetType, id, now()); err != nil {
		return false, err
	}
	return a.setHidden(ctx, targetType, id, hide)
}

// ── account deletion ────────────────────────────────────────────────────────

// deleteAccount deletes an account and everything it owns: the user row
// (vacancies, applications, shortlist, saved searches, views and usage
// cascade), reports about the user and their vacancies, and the user's files.
// Payments stay without a user: the charge id is needed for refunds.
// Active Stars subscriptions are cancelled by the caller first (needs the bot).
func (a *App) deleteAccount(ctx context.Context, userID string) error {
	u, err := findUser(ctx, a.db, userID)
	if err != nil || u == nil {
		return err
	}
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err := tx.Exec(ctx, `DELETE FROM "Report" WHERE "targetType" = 'user' AND "targetId" = $1`, userID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM "Report" WHERE "targetType" = 'vacancy' AND "targetId" IN (SELECT "id" FROM "Vacancy" WHERE "userId" = $1)`, userID); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM "User" WHERE "id" = $1`, userID); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}

	// Files go after the row: a failure here leaves orphaned files, never a half-deleted account
	prefixes := []string{}
	for _, folder := range storage.UserMediaFolders {
		prefixes = append(prefixes, folder+"/"+userID+"-")
	}
	for _, url := range []*string{u.VideoNoteURL, u.VideoNoteThumbURL, u.ThumbnailURL, u.ResumeURL} {
		// the dev sample video is shared by every dev-verified account
		if key := storage.KeyFromMediaURL(deref(url)); key != "" && !strings.HasPrefix(key, "samples/") {
			prefixes = append(prefixes, key)
		}
	}
	for _, p := range prefixes {
		if _, err := a.s3.DeleteByPrefix(ctx, p); err != nil {
			slog.Error("could not delete files", "prefix", p, "err", err)
		}
	}
	return nil
}

// ── billing ─────────────────────────────────────────────────────────────────

// subscriptionPeriodSeconds: Stars subscriptions renew every 30 days, the only period the Bot API accepts.
const subscriptionPeriodSeconds = 30 * 24 * 60 * 60

// encodeInvoicePayload says who pays for what. Telegram caps it at 128 bytes.
func encodeInvoicePayload(userID, plan string) string {
	b, _ := json.Marshal(struct {
		U string `json:"u"`
		P string `json:"p"`
	}{userID, plan})
	return string(b)
}

func decodeInvoicePayload(payload string) (userID, plan string, ok bool) {
	var p struct {
		U any `json:"u"`
		P any `json:"p"`
	}
	if json.Unmarshal([]byte(payload), &p) != nil {
		return "", "", false
	}
	u, uok := p.U.(string)
	pl, pok := p.P.(string)
	if !uok || !pok || !types.IsPaidPlan(pl) {
		return "", "", false
	}
	return u, pl, true
}

// adminPriceStars is what any plan costs an admin: the least Telegram takes, so
// that the whole purchase (invoice, payment, renewal, cancelling) can be gone
// through on production for next to nothing.
const adminPriceStars = 1

// planPrice is what a plan costs this buyer, in Stars.
func planPrice(plan string, admin bool) int {
	if admin {
		return adminPriceStars
	}
	return types.Limits[types.Plan(plan)].PriceStars
}

// isValidCharge: the amount must match the plan we sell today, in Stars. An
// admin may also have paid the admin price, and only an admin.
func isValidCharge(plan, currency string, amount int, admin bool) bool {
	if currency != "XTR" {
		return false
	}
	return amount == planPrice(plan, false) || (admin && amount == adminPriceStars)
}

type paymentResult struct {
	applied      bool
	planUntil    time.Time
	previousPlan types.Plan
}

// applyPayment applies a successful payment, idempotent on the charge id so a
// redelivered update never extends the plan twice. A renewal of the same plan
// extends from the current end; a switch to another plan starts now.
func (a *App) applyPayment(ctx context.Context, userID, plan string, stars int, chargeID string, recurring bool, expiresAt int64) (paymentResult, error) {
	tx, err := a.db.Begin(ctx)
	if err != nil {
		return paymentResult{}, err
	}
	defer tx.Rollback(ctx)

	var curPlan string
	var until *time.Time
	if err := tx.QueryRow(ctx, `SELECT "plan", "planUntil" FROM "User" WHERE "id" = $1 FOR UPDATE`, userID).Scan(&curPlan, &until); err != nil {
		return paymentResult{}, err
	}
	previous := effectivePlan(curPlan, until)

	var exists bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM "Payment" WHERE "telegramChargeId" = $1)`, chargeID).Scan(&exists); err != nil {
		return paymentResult{}, err
	}
	if exists {
		u := now()
		if until != nil {
			u = *until
		}
		return paymentResult{applied: false, planUntil: u, previousPlan: previous}, nil
	}

	t := now()
	base := t
	if string(previous) == plan && until != nil && until.After(t) {
		base = *until
	}
	newUntil := base.Add(planPeriodDays * 24 * time.Hour)
	if expiresAt > 0 {
		newUntil = time.Unix(expiresAt, 0).UTC()
	}

	if _, err := tx.Exec(ctx, `INSERT INTO "Payment" ("id", "userId", "plan", "stars", "telegramChargeId", "recurring", "createdAt") VALUES ($1, $2, $3, $4, $5, $6, $7)`,
		newID(), userID, plan, stars, chargeID, recurring, t); err != nil {
		return paymentResult{}, err
	}
	if _, err := tx.Exec(ctx, `UPDATE "User" SET "plan" = $2, "planUntil" = $3, "updatedAt" = $4 WHERE "id" = $1`, userID, plan, newUntil, t); err != nil {
		return paymentResult{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return paymentResult{}, err
	}
	return paymentResult{applied: true, planUntil: newUntil, previousPlan: previous}, nil
}

// recurringCharges lists a user's subscription charges, newest first.
func (a *App) recurringCharges(ctx context.Context, userID, exceptPlan string, limit int) ([]string, error) {
	rows, err := a.db.Query(ctx, `SELECT "telegramChargeId" FROM "Payment" WHERE "userId" = $1 AND "recurring" = true AND "plan" <> $2
		ORDER BY "createdAt" DESC LIMIT $3`, userID, exceptPlan, limit)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

// cancelSubscriptions stops the user's Stars subscriptions (all but keepPlan's).
// Best effort: a failure here must not undo the payment or the deletion.
func (a *App) cancelSubscriptions(ctx context.Context, telegramID int64, userID, keepPlan string, limit int) {
	if a.bot == nil {
		return
	}
	charges, err := a.recurringCharges(ctx, userID, keepPlan, limit)
	if err != nil {
		slog.Error("list subscriptions", "err", err)
		return
	}
	for _, c := range charges {
		if err := a.bot.api.EditUserStarSubscription(ctx, telegramID, c, true); err != nil {
			// already cancelled or expired subscriptions answer 400
			slog.Error("could not cancel subscription", "charge", c, "err", err)
		}
	}
}
