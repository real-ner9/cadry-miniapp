// Command reparseresumes re-extracts resumeText for every user with a stored
// PDF; run it after changing internal/pdftext. With -dry it only compares the
// stored text with a fresh extraction.
package main

import (
	"context"
	"flag"
	"fmt"
	"log/slog"
	"os"

	"github.com/joho/godotenv"

	"github.com/real-ner9/cadry-miniapp/apps/api/internal/config"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/db"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/pdftext"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/storage"
)

func main() {
	dry := flag.Bool("dry", false, "compare only, change nothing")
	flag.Parse()
	_ = godotenv.Load()
	if err := run(*dry); err != nil {
		slog.Error("reparse failed", "err", err)
		os.Exit(1)
	}
}

func run(dry bool) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	ctx := context.Background()
	pool, err := db.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	store := storage.New(cfg.S3Endpoint, cfg.S3Bucket, cfg.S3AccessKey, cfg.S3SecretKey)

	rows, err := pool.Query(ctx, `SELECT "id", coalesce("name", ''), "resumeUrl", coalesce("resumeText", '') FROM "User" WHERE "resumeUrl" LIKE $1`, storage.MediaPrefix+"/%")
	if err != nil {
		return err
	}
	type resume struct{ id, name, url, text string }
	var list []resume
	for rows.Next() {
		var r resume
		if err := rows.Scan(&r.id, &r.name, &r.url, &r.text); err != nil {
			return err
		}
		list = append(list, r)
	}
	rows.Close()
	fmt.Printf("Re-parsing %d resume(s)...\n", len(list))

	for _, r := range list {
		label := r.name
		if label == "" {
			label = r.id
		}
		data, err := store.Download(ctx, storage.KeyFromMediaURL(r.url))
		if err != nil {
			fmt.Printf("  %s: download failed: %v\n", label, err)
			continue
		}
		text, err := pdftext.Extract(data, pdftext.DefaultMaxChars)
		if err != nil {
			fmt.Printf("  %s: failed: %v\n", label, err)
			continue
		}
		if dry {
			fmt.Printf("  %s: stored %d chars, fresh %d chars\n    stored: %.120q\n    fresh:  %.120q\n", label, len([]rune(r.text)), len([]rune(text)), r.text, text)
			continue
		}
		var value *string
		if text != "" {
			value = &text
		}
		if _, err := pool.Exec(ctx, `UPDATE "User" SET "resumeText" = $2, "updatedAt" = now() AT TIME ZONE 'utc' WHERE "id" = $1`, r.id, value); err != nil {
			return err
		}
		fmt.Printf("  %s: %d chars\n", label, len([]rune(text)))
	}
	return nil
}
