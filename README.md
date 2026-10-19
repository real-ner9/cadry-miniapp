# Cadry Mini App

Hiring inside Telegram: a short video note (кружок) as your intro, a resume, and AI-powered candidate search. Telegram Mini App + bot, built on the Cadry codebase.

## Structure

| Path | Description |
|------|-------------|
| `apps/web` | Vite + React 19 mini app (port 3002) |
| `apps/api` | Hono API + grammY bot (port 3003) |
| `packages/types` | Shared TypeScript types |
| `packages/tsconfig` | Shared TS configurations |

## Getting started

```bash
npm install
docker compose up -d                  # postgres :5435, minio :9004 (console :9005)
cp apps/api/.env.example apps/api/.env
cd apps/api && npx prisma generate && npx prisma migrate deploy && npm run db:seed && cd ../..
npm run dev
```

- Web: http://localhost:3002 — runs in a plain browser with a mocked Telegram user (Savva, `telegramId=1`) as long as `ALLOW_UNSIGNED_INIT_DATA=true`
- API: http://localhost:3003/health

## Running inside Telegram

1. Create a bot in [@BotFather](https://t.me/BotFather), put `TELEGRAM_BOT_TOKEN` and `TELEGRAM_BOT_USERNAME` into `apps/api/.env`.
2. Expose the web app over HTTPS: `cloudflared tunnel --url http://localhost:3002` and copy the `https://*.trycloudflare.com` URL into `WEBAPP_URL`.
3. In BotFather: `/newapp` (or *Bot Settings → Menu Button*) with that URL.
4. Restart the API — the bot starts in long-polling mode. Open the mini app from the bot chat.

The onboarding flow asks new users to send a video note to the bot; the bot stores it in MinIO and sends an inline button back into the app.

## Scripts

```bash
npm run dev               # web + api
npm run check-types
npm run build
cd apps/api && npm run db:seed              # reseed fixtures (36 users, vacancies, shortlist)
cd apps/api && npm run db:seed-embeddings   # requires OPENAI_API_KEY
```
