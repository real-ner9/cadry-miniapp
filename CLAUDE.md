# CLAUDE.md

Guidance for Claude Code when working in this repository.

## What this is

**Cadry Mini App** — a Telegram Mini App for hiring, derived from the Cadry monorepo (`C:/projects/cadry`). A user's Telegram account is their account; a profile is a Telegram video note (кружок) + resume + short form; recruiters use AI/keyword search, vacancies and a shortlist. No feed, posts, chat, or follows.

## Workspace

- `apps/web` — Vite + React 19 mini app (port **3002**). `@tma.js/sdk-react` for Telegram, `react-i18next` (EN/RU), Zustand, TanStack Query, SCSS Modules, Motion v12.
- `apps/api` — Hono + Node (port **3003**). Prisma 7 + `@prisma/adapter-pg`, grammY bot running **inside the API process**, S3 via `@aws-sdk/client-s3` (SeaweedFS in docker-compose), `pdf-parse` for resume text, `@anthropic-ai/sdk` for AI candidate ranking (optional).
- `packages/types` — shared types, raw `.ts` (`@cadry/types`).
- `packages/tsconfig` — shared tsconfigs.

## Key flows

- **Auth**: `POST /api/auth/telegram { initData }` → `lib/telegramInitData.ts` verifies the HMAC → upsert `User` by `telegramId` → JWT. Web: `telegram/init.ts` boots the SDK (mocks the env in dev), `stores/authStore.ts` keeps the token in memory only.
- **Onboarding** (`RequireOnboarded` gate): `POST /api/onboarding/request-video-note` → bot DMs instructions → user sends a video note → `bot/bot.ts` `message:video_note` stores it in S3 and sets `verifiedAt` → web polls `/api/auth/me` → `POST /api/onboarding/complete` with the mini form. `POST /api/onboarding/dev-verify` fakes the note when `ALLOW_UNSIGNED_INIT_DATA=true`.
- **Search**: `POST /api/search` — signed-in users get Claude ranking of up to 40 candidates (`lib/ai/match.ts`, cached 15 min); keyword scoring in `lib/searchEngine.ts` picks the pool and is the fallback (no key, quota spent, model error). `GET /api/search/people`, `GET /api/search/vacancies` are keyword only.
- **Plans** (`free | pro | max`, limits and features in `packages/types/src/billing.ts`): `lib/plans.ts` resolves the effective plan (`planUntil` in the future) and meters AI actions per UTC day in `AiUsage` (atomic, refunded on model failure). Plan-gated endpoints answer 403 `code: "plan_limit"`; the web redirects to `/plans`. Each plan uses its own model (`lib/ai/client.ts`: Haiku / Sonnet / Opus).
- **Payments**: Telegram Stars, 30-day auto-renewing subscription. `POST /api/billing/invoice` → `createInvoiceLink` → web `invoice.openUrl`; the bot validates `pre_checkout_query` and applies `successful_payment` idempotently by charge id (`lib/billing.ts`), cancelling the old plan's subscription on a switch. `/paysupport` is required by Telegram. Dev: `POST /api/billing/dev-activate { plan }`.
- **AI features** (`routes/ai.ts`, `lib/ai/features.ts`): candidate analysis, compare 2-4, vacancy draft (Max), profile review (all plans). Applicant scoring (`lib/applicantScoring.ts`, Pro+) scores on apply and messages the owner. Saved searches (`lib/savedSearchJob.ts`, Pro+) are checked hourly against new/edited profiles; Claude runs only when there are new candidates. Profile views are recorded in `GET /api/users/:id`.
- **Video interview**: a vacancy may have up to 3 `questions`. Applying starts an interview (`VacancyApplication.status = "interview"`, `lib/interview.ts`): the bot asks the questions one by one and takes each video note as the next answer (`InterviewAnswer`, files under `answers/`) instead of updating the profile intro; `/cancel` drops it, it expires after 24h. After the last answer the application becomes `submitted`, the answers are transcribed (`lib/ai/transcribe.ts`, OpenAI-compatible: `TRANSCRIBE_BASE_URL` / `TRANSCRIBE_MODEL`, Groq works by env alone) and applicant scoring reads the transcripts. Owners read transcripts and watch the notes at `/vacancy/:id/applicant/:userId`. AI never judges faces or voices, only what was said. Dev/e2e: `POST /api/vacancies/:id/dev-answers`.
- **Employer workspace** (`/hr`, `apps/web/src/hr/`): a desktop app shell in the same SPA: the window never scrolls, each pane does (sidebar; vacancies table → applicants list + candidate panel with stage filters and ↑/↓ keys, AI search, a drag-and-drop shortlist board with a drawer). Below 900px it folds to one pane at a time. CSS module class names are camelCase only (`localsConvention`), so no `stage_new`-style names. It has no initData: `authStore` runs in `mode: "web"` with the JWT in localStorage. Sign-in goes through the bot: `POST /api/auth/web/start` → `t.me/<bot>?start=login_<id>` → the bot asks to confirm (`wl:<id>` button) → the page's poll of `GET /api/auth/web/:id` gets the session once (`WebLogin`, 10 min); the same link is a QR code on wide screens. In production a browser outside Telegram is sent to `/hr`. Dev: "Dev: sign in as Savva" on the login screen. Phone pages reused under `HrPage` (`.embedded`): the vacancy form (`/hr/vacancies/new`, `/hr/vacancies/:id/edit` via `EditVacancy` → `PATCH /api/vacancies/:id`, owner only) and plans (`/hr/plans`: outside Telegram the Stars invoice link opens in the Telegram app and the page polls `/api/billing` until the plan changes). `usePlansPath()` picks `/hr/plans` or `/plans` for upgrade links.
- **Shortlist**: `routes/shortlist.ts`, stages `new | contacted | interview | offer | rejected`. Lists attach `shortlist: { stage } | null` for the viewer via `lib/shortlist.ts`.
- **Media**: private S3 bucket (created on startup), served by the API at `GET /api/media/<key>` with Range support and a one-year immutable cache; the DB stores those relative URLs (`lib/s3.ts`, `routes/media.ts`). Avatars are re-encoded by sharp (512px webp, EXIF stripped). User files are keyed `<folder>/<userId>-<random>`: the random part makes links unguessable (the link is the access), the prefix lets account deletion find them. Telegram file links carry the bot token, so the bot always copies files into S3.
- **Consent & legal**: `RequireConsent` sends anyone whose `consentVersion` isn't `LEGAL_VERSION` (`packages/types/src/legal.ts`) to `/consent`; `POST /api/me/consent` stores it, and the bot refuses video notes before consent. Bump `LEGAL_VERSION` when the documents change materially and everyone re-accepts. The texts are in `apps/web/src/legal/documents.ts` (ru/en); operator name, contact and jurisdiction in `legal/config.ts`. `/legal/:doc` and `/goodbye` are public (no auth); the bot answers `/privacy` and sets its menu button and commands on startup.
- **Moderation**: `POST /api/reports` (user or vacancy, one open report per reporter) → moderators (`MODERATOR_TELEGRAM_IDS`) get it in the bot with Hide / Keep buttons; 3 open reports hide the target until they decide (`lib/moderation.ts`). Hidden users and vacancies drop out of every list via `visibleUser` / `visibleVacancy`; owners still see their own.
- **Account deletion**: `DELETE /api/me` cancels Stars subscriptions, deletes the user (cascades) and every file under `<folder>/<userId>-` in S3 (`lib/account.ts`); payments survive with `userId = null`. User-owned keys must keep that prefix.
- **Messaging**: no in-app chat — `openTelegramLink("https://t.me/<tgUsername>")`.

## Conventions

- Bot text lives in `apps/api/src/bot/messages.ts` (ru/en); UI text in `apps/web/src/i18n/{en,ru}.json`. Add keys to both.
- Pages set their header through `useHeader()`; inside Telegram the native BackButton replaces the arrow (`telegram/useBackButton.ts`). Pages own their top padding (`calc($mobileNavHeight + var(--sat) + …)`).
- Editable profile fields are whitelisted in `apps/api/src/lib/profileFields.ts`.
- Dev DB is local-only; `prisma migrate reset` + `npm run db:seed` is the normal reset. Seed data is in `prisma/seedData.ts`.

## Testing

- AI is off for test traffic: requests with `X-Cadry-No-AI: 1` skip Claude (honoured only with `ALLOW_UNSIGNED_INIT_DATA=true`). Playwright and `test/api.test.ts` send it, so suites are free and deterministic; AI screens are covered through their fallback/error states.
- API: `npm test` in `apps/api` (vitest). Unit tests sit next to the code (`src/**/*.test.ts`); `test/api.test.ts` hits the running dev API and `src/bot/bot.test.ts` drives grammY with synthetic updates (Bot API stubbed via `bot.api.config.use`, file download served from `prisma/samples/`).
- Web: `npm run test:e2e` in `apps/web` (Playwright, Chromium only). Serial, shared dev account (Savva, reset through `POST /api/onboarding/dev-reset`), projects `pixel` (mini app), `desktop` (1440px, workspace only: `e2e/hr.spec.ts`) and `narrow` (320px, both); every page load asserts no horizontal overflow. Screenshots land in `e2e/screenshots/` (gitignored) — read them to review the UI.
- `npx tsx scripts/seedDevMedia.ts` uploads the sample video note the dev-verify shortcut points at.
- Run `npm run check-types`, `npm test` and `npm run test:e2e` before pushing.

## Shared types at runtime

`@cadry/types` ships `.ts` sources for dev tools (tsx, Vite, vitest) and builds to `dist` for production: the compiled API starts with `node --conditions=compiled`, which picks `dist/index.js` through the package's `"compiled"` export condition. Relative imports inside the package need `.js` extensions.

## Commands

```bash
npm run dev                       # both apps
npm run dev -- --filter=web       # or api
npm run check-types
cd apps/api && npm run db:seed
docker compose up -d              # postgres :5435, SeaweedFS S3 :9004 (compose project: cadry-miniapp)
```

## Environment

See `apps/api/.env.example`. In dev `ALLOW_UNSIGNED_INIT_DATA=true` lets the browser run with a mocked Telegram user (Savva, `telegramId=1`); the bot only starts when `TELEGRAM_BOT_TOKEN` is set. Production requires the bot token, `WEBAPP_URL` (https) and refuses unsigned initData.
