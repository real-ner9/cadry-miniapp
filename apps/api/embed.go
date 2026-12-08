// Package api embeds the files the binary ships with: the SQL migrations and
// the dev sample video note.
package api

import "embed"

// Migrations holds migrations/<timestamp>_<name>/migration.sql, applied in name order.
//
//go:embed migrations
var Migrations embed.FS

// Samples holds the dev video note the dev-verify shortcut points at.
//
//go:embed samples
var Samples embed.FS

// Assets holds the pictures the bot sends (assets/bot/<name>-<language>.jpg),
// rendered by apps/web/scripts/brand-images.mjs.
//
//go:embed assets
var Assets embed.FS
