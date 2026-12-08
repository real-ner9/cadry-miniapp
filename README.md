# Cadry Mini App

Hiring inside Telegram: a short video note (кружок) as your intro, a resume, and AI-powered candidate search. Telegram Mini App + bot, built on the Cadry codebase.

## Structure

| Path | Description |
|------|-------------|
| `apps/web` | Vite + React 19 mini app (port 3002) |
| `apps/api` | Go API + Telegram bot (port 3003) |
| `packages/types` | TypeScript types for the web (the API mirrors them in Go) |
| `packages/tsconfig` | Shared TS configurations |

## Getting started

```bash
npm install                           # also needs Go 1.27+ on PATH
docker compose up -d                  # postgres :5435, SeaweedFS S3 :9004
cp apps/api/.env.example apps/api/.env
cd apps/api && npm run db:seed && npm run media:seed && cd ../..   # migrations run on API start too
npm run dev
```

- Web: http://localhost:3002 — a plain browser gets the landing page and the employer workspace at `/hr`, like production; the mini app itself opens inside Telegram (see below). The automated tests mock a Telegram user instead (the dev account: `DEV_TELEGRAM_*` in `apps/api/.env`)
- API: http://localhost:3003/health

## Running inside Telegram

1. Create a bot in [@BotFather](https://t.me/BotFather), put `TELEGRAM_BOT_TOKEN` and `TELEGRAM_BOT_USERNAME` into `apps/api/.env`.
2. Expose the web app over HTTPS: `npm run tunnel` runs the named Cloudflare tunnel `cadry-local` (`cloudflared.yml`) → https://cadry-local.ner9.com → Vite :3002. DNS: proxied CNAME `cadry-local` → `b795936f-d634-4ff8-a481-5dfdde60ec87.cfargotunnel.com` in the ner9.com zone (added in the dashboard — `~/.cloudflared/cert.pem` is scoped to another zone, so don't use `cloudflared tunnel route dns`).
3. The bot's menu button already opens that URL (`setChatMenuButton`); for a `t.me/<bot>/<app>` link also register it in BotFather with `/newapp`.
4. Restart the API — the bot starts in long-polling mode. Open the mini app from the bot chat.

The onboarding flow asks new users to send a video note to the bot; the bot stores it in S3 (SeaweedFS locally) and sends an inline button back into the app.

## Testing

```bash
cd apps/api && npm test            # go test (unit, DB/S3 integration, bot handlers against a fake Bot API,
                                   # Claude request shape) + HTTP contract tests against the running dev API
cd apps/web && npm run test:e2e    # playwright: full user journeys with the mocked Telegram user on two
                                   # viewports (393px / 320px), screenshots in apps/web/e2e/screenshots/
```

Both suites expect `docker compose up -d` and `npm run dev` to be running (Playwright starts the dev
servers itself if they are not). They use throwaway accounts (`telegramId` 1 and 900001-900099) and leave
the seeded data intact.

## Scripts

```bash
npm run dev               # web + api (the API rebuilds on change)
npm run check-types
npm run build
cd apps/api && npm run db:seed              # reseed demo data (35 people, vacancies, shortlist); keeps the dev account
cd apps/web && node scripts/brand-images.mjs  # re-render the bot banners, og.png and the BotFather pictures in /brand
```

## License

[MIT](LICENSE)
