package app

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"
)

// The browser tests run as the dev account, which in dev is usually a real
// person's Telegram account with a real profile, and they rewrite it: reset
// it to "just signed up", onboard it again with made-up data, switch plans.
// So a run takes a snapshot of the account first and puts it back when it
// ends (Playwright's globalSetup / globalTeardown call these two endpoints).
// Nothing here exists outside dev.

// snapshotTables: what of an account a test run may change, and how its rows are found.
var snapshotTables = []struct{ table, where string }{
	{"User", `"id" = $1`},
	{"Shortlist", `"ownerId" = $1`},
	{"SavedSearch", `"userId" = $1`},
	{"ContactRequest", `"fromId" = $1 OR "toId" = $1`},
}

// A run that died without restoring leaves its snapshot behind, and the next
// run must restore that one rather than snapshot the mess. Past this age it is
// taken to be forgotten and a fresh one replaces it.
const snapshotMaxAge = 3 * time.Hour

func snapshotName(table string) string { return `"_dev_snapshot_` + strings.ToLower(table) + `"` }

func (a *App) snapshotAge(ctx context.Context, id string) (time.Duration, bool) {
	var exists bool
	if err := a.db.QueryRow(ctx, `SELECT to_regclass('public._dev_snapshot_user') IS NOT NULL`).Scan(&exists); err != nil || !exists {
		return 0, false
	}
	var taken time.Time
	if err := a.db.QueryRow(ctx, `SELECT "_takenAt" FROM "_dev_snapshot_user" WHERE "id" = $1`, id).Scan(&taken); err != nil {
		return 0, false
	}
	return time.Since(taken), true
}

// POST /api/onboarding/dev-snapshot — remember the account as it is now
func (a *App) handleDevSnapshot(w http.ResponseWriter, r *http.Request) {
	if a.devOnly(w) {
		return
	}
	ctx, id := r.Context(), userID(r)
	if age, found := a.snapshotAge(ctx, id); found && age < snapshotMaxAge {
		ok(w, map[string]any{"taken": false, "kept": true})
		return
	}
	tx, err := a.db.Begin(ctx)
	if err != nil {
		panic(err)
	}
	defer tx.Rollback(ctx)
	for _, t := range snapshotTables {
		if _, err := tx.Exec(ctx, `DROP TABLE IF EXISTS `+snapshotName(t.table)); err != nil {
			panic(err)
		}
		// CREATE TABLE AS takes no parameters, and the id comes from the session, not from the request
		where := strings.ReplaceAll(t.where, "$1", "'"+strings.ReplaceAll(id, "'", "''")+"'")
		if _, err := tx.Exec(ctx, fmt.Sprintf(`CREATE TABLE %s AS SELECT (now() AT TIME ZONE 'utc') AS "_takenAt", t.* FROM %q t WHERE %s`,
			snapshotName(t.table), t.table, where)); err != nil {
			panic(err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		panic(err)
	}
	ok(w, map[string]any{"taken": true})
}

// POST /api/onboarding/dev-restore — put the account back as the snapshot has it
func (a *App) handleDevRestore(w http.ResponseWriter, r *http.Request) {
	if a.devOnly(w) {
		return
	}
	ctx, id := r.Context(), userID(r)
	if _, found := a.snapshotAge(ctx, id); !found {
		ok(w, map[string]any{"restored": false})
		return
	}
	tx, err := a.db.Begin(ctx)
	if err != nil {
		panic(err)
	}
	defer tx.Rollback(ctx)
	for _, t := range snapshotTables {
		rows, err := tx.Query(ctx, `SELECT quote_ident(column_name) FROM information_schema.columns
			WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position`, t.table)
		if err != nil {
			panic(err)
		}
		cols := []string{}
		for rows.Next() {
			var c string
			if err := rows.Scan(&c); err != nil {
				panic(err)
			}
			cols = append(cols, c)
		}
		rows.Close()
		if t.table == "User" {
			// The row stays (everything else hangs off it); every column but the id goes back
			sets := []string{}
			for _, c := range cols {
				if c != `id` && c != `"id"` {
					sets = append(sets, c+" = s."+c)
				}
			}
			if _, err := tx.Exec(ctx, `UPDATE "User" u SET `+strings.Join(sets, ", ")+` FROM "_dev_snapshot_user" s WHERE u."id" = s."id" AND u."id" = $1`, id); err != nil {
				panic(err)
			}
			continue
		}
		if _, err := tx.Exec(ctx, fmt.Sprintf(`DELETE FROM %q WHERE %s`, t.table, t.where), id); err != nil {
			panic(err)
		}
		// A row may point at someone a later reseed removed; such rows are dropped rather than failing the restore
		list := strings.Join(cols, ", ")
		if _, err := tx.Exec(ctx, `SAVEPOINT refill`); err != nil {
			panic(err)
		}
		if _, err := tx.Exec(ctx, fmt.Sprintf(`INSERT INTO %q (%s) SELECT %s FROM %s ON CONFLICT DO NOTHING`, t.table, list, list, snapshotName(t.table))); err != nil {
			slog.Warn("dev restore: rows not put back", "table", t.table, "err", err)
			if _, err := tx.Exec(ctx, `ROLLBACK TO SAVEPOINT refill`); err != nil {
				panic(err)
			}
		}
	}
	for _, t := range snapshotTables {
		if _, err := tx.Exec(ctx, `DROP TABLE IF EXISTS `+snapshotName(t.table)); err != nil {
			panic(err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		panic(err)
	}
	ok(w, map[string]any{"restored": true})
}
