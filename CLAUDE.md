# CLAUDE.md

Guidance for Claude Code when working in this repository.

## What this is

**Cadry Mini App** — a Telegram Mini App for hiring, derived from the Cadry monorepo (`C:/projects/cadry`). A user's Telegram account is their account; a profile is a Telegram video note (кружок) + resume + short form; recruiters use AI/keyword search, vacancies and a shortlist. No feed, posts, chat, or follows.

## Workspace

- `apps/web` — Vite + React 19 mini app (port **3002**). `@tma.js/sdk-react` for Telegram, `react-i18next` (EN/RU), Zustand, TanStack Query, SCSS Modules, Motion v12.
- `apps/api` — Hono + Node (port **3003**). Prisma 7 + `@prisma/adapter-pg`, grammY bot running **inside the API process**, MinIO via `@aws-sdk/client-s3`, `pdf-parse` for resume text, optional OpenAI embeddings.
- `packages/types` — shared types, raw `.ts` (`@cadry/types`).
- `packages/tsconfig` — shared tsconfigs.

## Key flows

- **Auth**: `POST /api/auth/telegram { initData }` → `lib/telegramInitData.ts` verifies the HMAC → upsert `User` by `telegramId` → JWT. Web: `telegram/init.ts` boots the SDK (mocks the env in dev), `stores/authStore.ts` keeps the token in memory only.
- **Onboarding** (`RequireOnboarded` gate): `POST /api/onboarding/request-video-note` → bot DMs instructions → user sends a video note → `bot/bot.ts` `message:video_note` downloads it to MinIO and sets `verifiedAt` → web polls `/api/auth/me` → `POST /api/onboarding/complete` with the mini form. `POST /api/onboarding/dev-verify` fakes the note when `ALLOW_UNSIGNED_INIT_DATA=true`.
- **Search**: `POST /api/search` (keyword scoring in `lib/searchEngine.ts` + semantic fallback), `GET /api/search/people`, `GET /api/search/vacancies`.
- **Shortlist**: `routes/shortlist.ts`, stages `new | contacted | interview | offer | rejected`. Lists attach `shortlist: { stage } | null` for the viewer via `lib/shortlist.ts`.
- **Messaging**: no in-app chat — `openTelegramLink("https://t.me/<tgUsername>")`.

## Conventions

- Bot text lives in `apps/api/src/bot/messages.ts` (ru/en); UI text in `apps/web/src/i18n/{en,ru}.json`. Add keys to both.
- Pages set their header through `useHeader()`; inside Telegram the native BackButton replaces the arrow (`telegram/useBackButton.ts`). Pages own their top padding (`calc($mobileNavHeight + var(--sat) + …)`).
- Editable profile fields are whitelisted in `apps/api/src/lib/profileFields.ts`.
- Dev DB is local-only; `prisma migrate reset` + `npm run db:seed` is the normal reset. Seed data is in `prisma/seedData.ts`.

## Commands

```bash
npm run dev                       # both apps
npm run dev -- --filter=web       # or api
npm run check-types
cd apps/api && npm run db:seed
docker compose up -d              # postgres :5435, minio :9004/:9005 (compose project: cadry-miniapp)
```

## Environment

See `apps/api/.env.example`. In dev `ALLOW_UNSIGNED_INIT_DATA=true` lets the browser run with a mocked Telegram user (Savva, `telegramId=1`); the bot only starts when `TELEGRAM_BOT_TOKEN` is set. Production requires the bot token, `WEBAPP_URL` (https) and refuses unsigned initData.
