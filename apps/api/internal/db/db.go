// Package db opens the Postgres pool and applies the SQL migrations.
package db

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io/fs"
	"log/slog"
	"path"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Open connects with the session in UTC: every timestamp column is
// TIMESTAMP(3) without a zone and holds UTC.
func Open(ctx context.Context, url string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(stripPrismaParams(url))
	if err != nil {
		return nil, err
	}
	cfg.MaxConns = 10
	cfg.MaxConnIdleTime = 30 * time.Second
	cfg.ConnConfig.RuntimeParams["timezone"] = "UTC"
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, err
	}
	return pool, nil
}

// stripPrismaParams drops the ?schema= parameter Prisma URLs carry; Postgres
// would reject it as an unknown runtime parameter.
func stripPrismaParams(url string) string {
	i := strings.IndexByte(url, '?')
	if i < 0 {
		return url
	}
	var keep []string
	for _, p := range strings.Split(url[i+1:], "&") {
		if !strings.HasPrefix(p, "schema=") && p != "" {
			keep = append(keep, p)
		}
	}
	if len(keep) == 0 {
		return url[:i]
	}
	return url[:i] + "?" + strings.Join(keep, "&")
}

// Migrate applies every migration not applied yet, in name order. Applied
// migrations are tracked in _prisma_migrations, the table Prisma Migrate kept,
// so databases migrated by the Node API carry on where they were.
func Migrate(ctx context.Context, pool *pgxpool.Pool, migrations fs.FS, dir string) error {
	conn, err := pool.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()

	// One migrator at a time across instances
	if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock(72707369)`); err != nil {
		return err
	}
	defer conn.Exec(context.WithoutCancel(ctx), `SELECT pg_advisory_unlock(72707369)`)

	_, err = conn.Exec(ctx, `CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
		"id" VARCHAR(36) PRIMARY KEY NOT NULL,
		"checksum" VARCHAR(64) NOT NULL,
		"finished_at" TIMESTAMPTZ,
		"migration_name" VARCHAR(255) NOT NULL,
		"logs" TEXT,
		"rolled_back_at" TIMESTAMPTZ,
		"started_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
		"applied_steps_count" INTEGER NOT NULL DEFAULT 0
	)`)
	if err != nil {
		return err
	}

	applied := map[string]bool{}
	rows, err := conn.Query(ctx, `SELECT "migration_name" FROM "_prisma_migrations" WHERE "finished_at" IS NOT NULL AND "rolled_back_at" IS NULL`)
	if err != nil {
		return err
	}
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			rows.Close()
			return err
		}
		applied[name] = true
	}
	rows.Close()

	entries, err := fs.ReadDir(migrations, dir)
	if err != nil {
		return err
	}
	var names []string
	for _, e := range entries {
		if e.IsDir() {
			names = append(names, e.Name())
		}
	}
	sort.Strings(names)

	for _, name := range names {
		if applied[name] {
			continue
		}
		sql, err := fs.ReadFile(migrations, path.Join(dir, name, "migration.sql"))
		if err != nil {
			return fmt.Errorf("migration %s: %w", name, err)
		}
		sum := sha256.Sum256(sql)
		tx, err := conn.Begin(ctx)
		if err != nil {
			return err
		}
		started := time.Now()
		if _, err := tx.Exec(ctx, string(sql)); err != nil {
			tx.Rollback(ctx)
			return fmt.Errorf("migration %s failed: %w", name, err)
		}
		_, err = tx.Exec(ctx, `INSERT INTO "_prisma_migrations" ("id", "checksum", "finished_at", "migration_name", "started_at", "applied_steps_count")
			VALUES (gen_random_uuid()::text, $1, now(), $2, $3, 1)`, hex.EncodeToString(sum[:]), name, started)
		if err != nil {
			tx.Rollback(ctx)
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		slog.Info("migration applied", "name", name)
	}
	return nil
}
