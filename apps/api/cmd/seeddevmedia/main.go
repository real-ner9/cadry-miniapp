// Command seeddevmedia uploads the bundled sample video note (samples/) to S3,
// so the dev-only onboarding shortcut and the e2e tests use the real
// /api/media path.
package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"

	"github.com/joho/godotenv"

	api "github.com/real-ner9/cadry-miniapp/apps/api"
	"github.com/real-ner9/cadry-miniapp/apps/api/internal/storage"
)

func main() {
	_ = godotenv.Load()
	store := storage.New(os.Getenv("S3_ENDPOINT"), os.Getenv("S3_BUCKET"), os.Getenv("S3_ACCESS_KEY"), os.Getenv("S3_SECRET_KEY"))
	ctx := context.Background()
	if err := store.EnsureBucket(ctx); err != nil {
		slog.Error("bucket", "err", err)
		os.Exit(1)
	}
	for _, f := range []struct{ name, contentType string }{
		{"dev-video-note.mp4", "video/mp4"},
		{"dev-video-note.jpg", "image/jpeg"},
	} {
		data, err := api.Samples.ReadFile("samples/" + f.name)
		if err != nil {
			slog.Error("read sample", "err", err)
			os.Exit(1)
		}
		url, err := store.Upload(ctx, data, "samples/"+f.name, f.contentType)
		if err != nil {
			slog.Error("upload", "err", err)
			os.Exit(1)
		}
		fmt.Println("uploaded:", url)
	}
}
