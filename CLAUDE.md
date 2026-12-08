# CLAUDE.md

Guidance for Claude Code when working in this repository.

## What this is

**Cadry Mini App** — a Telegram Mini App for hiring, derived from the Cadry monorepo (`C:/projects/cadry`). A user's Telegram account is their account; a profile is a Telegram video note (кружок) + resume + short form; recruiters use AI/keyword search, vacancies and a shortlist. No feed, posts, chat, or follows.

## Workspace

- `apps/web` — Vite + React 19 mini app (port **3002**). `@tma.js/sdk-react` for Telegram, `react-i18next` (EN/RU), Zustand, TanStack Query, SCSS Modules, Motion v12.
- `apps/api` — Go (port **3003**), module `github.com/real-ner9/cadry-miniapp/apps/api`. `net/http` routing, pgx (hand-written SQL), the Telegram bot running **inside the API process** on its own small Bot API client (`internal/tg`), S3 via aws-sdk-go-v2 (SeaweedFS in docker-compose), PDFium compiled to WebAssembly for resume text (`internal/pdftext`), `anthropic-sdk-go` for AI (optional). `cmd/api` is the server, `cmd/seed`, `cmd/seeddevmedia`, `cmd/reparseresumes` are tools; almost everything else is `internal/app`. Its `package.json` only wires Go into npm/turbo and runs the HTTP contract tests.
- `packages/types` — shared types, raw `.ts` (`@cadry/types`), used by the web and the contract tests. The API mirrors the JSON shapes and constants in `internal/types` (see "Shared types").
- `packages/tsconfig` — shared tsconfigs.

## Key flows

- **Auth**: `POST /api/auth/telegram { initData }` → `internal/initdata` verifies the HMAC → upsert `User` by `telegramId` → JWT. Web: `telegram/init.ts` boots the SDK (mocks the env in dev), `stores/authStore.ts` keeps the token in memory only.
- **Onboarding** (`RequireOnboarded` gate): `POST /api/onboarding/request-video-note` → bot DMs instructions → user sends a video note → the bot (`internal/app/bot.go`, `onVideoNote`) stores it in S3 and sets `verifiedAt` → web polls `/api/auth/me` → `POST /api/onboarding/complete` with the mini form. `POST /api/onboarding/dev-verify` fakes the note when `ALLOW_UNSIGNED_INIT_DATA=true`.
- **Search**: `POST /api/search` — signed-in users get Claude ranking of up to 40 candidates (`internal/ai/match.go`, cached 15 min); keyword scoring in `internal/search` picks the pool and is the fallback (no key, quota spent, model error). `GET /api/search/people`, `GET /api/search/vacancies` are keyword only.
- **Plans** (`free | pro | max`, limits and features in `packages/types/src/billing.ts`, mirrored in `internal/types/plans.go`): `internal/app/domain.go` resolves the effective plan (`planUntil` in the future) and meters AI actions per UTC day in `AiUsage` (atomic, refunded on model failure). Plan-gated endpoints answer 403 `code: "plan_limit"`; the web redirects to `/plans`. Each plan uses its own model (`internal/ai/client.go`: Haiku / Sonnet / Opus; Pro and Max requests carry Anthropic's server-side refusal fallback, `fallbacks: "default"`).
- **Payments**: Telegram Stars, 30-day auto-renewing subscription. `POST /api/billing/invoice` → `createInvoiceLink` → web `invoice.openUrl`; the bot validates `pre_checkout_query` and applies `successful_payment` idempotently by charge id (`applyPayment`), cancelling the old plan's subscription on a switch. `/paysupport` is required by Telegram. Dev: `POST /api/billing/dev-activate { plan }`.
- **AI features** (`internal/app/h_misc.go`, `internal/ai/features.go`): candidate analysis, compare 2-4, vacancy draft (Max), profile review (all plans). Applicant scoring (`scoreUnscoredApplicants`, Pro+) scores on apply and messages the owner. Saved searches (`runSavedSearchCheck`, Pro+) are checked hourly against new/edited profiles; Claude runs only when there are new candidates. Profile views are recorded in `GET /api/users/:id`.
- **Video interview**: a vacancy may have up to 3 `questions`. Applying starts an interview (`VacancyApplication.status = "interview"`, `internal/app/interview.go`): the bot asks the questions one by one and takes each video note as the next answer (`InterviewAnswer`, files under `answers/`) instead of updating the profile intro; `/cancel` drops it, it expires after 24h. After the last answer the application becomes `submitted`, the answers are transcribed (`internal/ai/transcribe.go`, OpenAI-compatible: `TRANSCRIBE_BASE_URL` / `TRANSCRIBE_MODEL`, Groq works by env alone) and applicant scoring reads the transcripts. Owners read transcripts and watch the notes at `/vacancy/:id/applicant/:userId`. AI never judges faces or voices, only what was said. Dev/e2e: `POST /api/vacancies/:id/dev-answers`.
- **Employer workspace** (`/hr`, `apps/web/src/hr/`): a desktop app shell in the same SPA: the window never scrolls, each pane does (sidebar; vacancies table → applicants list + candidate panel with stage filters and ↑/↓ keys, AI search, a drag-and-drop shortlist board with a drawer). Below 900px it folds to one pane at a time. CSS module class names are camelCase only (`localsConvention`), so no `stage_new`-style names. It has no initData: `authStore` runs in `mode: "web"` with the JWT in localStorage. Sign-in goes through the bot: `POST /api/auth/web/start` → `t.me/<bot>?start=login_<id>` → the bot asks to confirm (`wl:<id>` button) → the page's poll of `GET /api/auth/web/:id` gets the session once (`WebLogin`, 10 min); the same link is a QR code on wide screens. In production a browser outside Telegram is sent to `/hr`. Dev: "Dev: sign in as Savva" on the login screen. Phone pages reused under `HrPage` (`.embedded`): the vacancy form (`/hr/vacancies/new`, `/hr/vacancies/:id/edit` via `EditVacancy` → `PATCH /api/vacancies/:id`, owner only) and plans (`/hr/plans`: outside Telegram the Stars invoice link opens in the Telegram app and the page polls `/api/billing` until the plan changes). `usePlansPath()` picks `/hr/plans` or `/plans` for upgrade links.
- **Shortlist**: stages `new | contacted | interview | offer | rejected`. Lists attach `shortlist: { stage } | null` for the viewer via `shortlistStages`.
- **Media**: private S3 bucket (created on startup), served by the API at `GET /api/media/<key>` with Range support and a one-year immutable cache; the DB stores those relative URLs (`internal/storage`, `internal/app/h_media.go`). Avatars are re-encoded to a 512px webp (EXIF orientation applied, metadata dropped); the image codecs run as WebAssembly (build tag `nodynamic`), so the binary needs no system libraries. User files are keyed `<folder>/<userId>-<random>`: the random part makes links unguessable (the link is the access), the prefix lets account deletion find them. Telegram file links carry the bot token, so the bot always copies files into S3.
- **Consent & legal**: `RequireConsent` sends anyone whose `consentVersion` isn't `LEGAL_VERSION` (`packages/types/src/legal.ts`) to `/consent`; `POST /api/me/consent` stores it, and the bot refuses video notes before consent. Bump `LEGAL_VERSION` when the documents change materially and everyone re-accepts. The texts are in `apps/web/src/legal/documents.ts` (ru/en); operator name, contact and jurisdiction in `legal/config.ts`. `/legal/:doc` and `/goodbye` are public (no auth); the bot answers `/privacy` and sets its menu button and commands on startup.
- **Moderation**: `POST /api/reports` (user or vacancy, one open report per reporter) → moderators (`MODERATOR_TELEGRAM_IDS`) get it in the bot with Hide / Keep buttons; 3 open reports hide the target until they decide (`fileReport`). Hidden users and vacancies drop out of every list via `visibleUserSQL` / `visibleVacancySQL`; owners still see their own.
- **Account deletion**: `DELETE /api/me` cancels Stars subscriptions, deletes the user (cascades) and every file under `<folder>/<userId>-` in S3 (`deleteAccount`); payments survive with `userId = null`. User-owned keys must keep that prefix.
- **Landing page** (`apps/web/src/pages/Landing/`): what a production browser outside Telegram gets on any path except `/hr` and `/legal/*` (`main.tsx` picks the mode; dev shows it under `/landing`). Two versions with their own address: `/employers` (a centred hero over a drawn workspace, first button goes to `/hr`) and `/candidates` (a drawn bot chat on a phone, first button goes to the bot, plus a QR code on wide screens); the bare path picks employers on a wide screen and candidates on a phone. Public, no sign-in; the bot link comes from `GET /api/public/config`. The example UI is drawn in CSS on purpose: no real faces or made-up numbers on a public page. Texts under `landing` in the i18n files.
- **Bot's public face**: `/start` sends the banner with "Open Cadry" and "How it works" (`about` callback, also `/about`); `sendPicture` uploads the embedded picture once and reuses Telegram's file id. The bot sets its description and short description on startup; the picture above the description and the avatar can only be uploaded in BotFather (files in `/brand`). All pictures (`apps/api/assets/bot`, `apps/web/public/og.png`, `/brand`) are rendered by `node scripts/brand-images.mjs` in `apps/web`; change the script and re-run instead of editing the files.
- **Error alerts** (`internal/alert`): every ERROR log line is also sent through the bot to `ALERT_TELEGRAM_IDS` (production falls back to the moderators), the same message at most once per 10 minutes and 20 alerts an hour. So log at ERROR only what a person should look at.
- **Messaging**: no in-app chat — `openTelegramLink("https://t.me/<tgUsername>")`.

## Conventions

- Bot text lives in `apps/api/internal/app/bot_messages.go` (ru/en); UI text in `apps/web/src/i18n/{en,ru}.json`. Add keys to both.
- Pages set their header through `useHeader()`; inside Telegram the native BackButton replaces the arrow (`telegram/useBackButton.ts`). Pages own their top padding (`calc($mobileNavHeight + var(--sat) + …)`).
- Editable profile fields are whitelisted in `pickProfileFields` (`apps/api/internal/app/users.go`).
- SQL is hand-written against Prisma's old table names (quoted camelCase: `"User"."telegramId"`). Ids are cuids (`newID`); every update of `User`, `Shortlist` and `VacancyApplication` sets `"updatedAt"` itself (`updateUser` does it for users), since nothing else does. Timestamps are `TIMESTAMP(3)` in UTC; use `now()` from `util.go`, not SQL `now()`.
- Migrations: `apps/api/migrations/<YYYYMMDDHHMMSS>_<name>/migration.sql`, plain SQL, applied in name order when the API starts (`internal/db`) and recorded in `_prisma_migrations`, the table Prisma kept, so existing databases carry on. Never edit an applied migration; add a new folder.
- Dev DB is local-only; `npm run db:seed` (Go, `cmd/seed`, fixtures in `cmd/seed/seed_data.json`) wipes users, vacancies and the shortlist and refills them. It deletes real dev accounts too.

## Testing

- AI is off for test traffic: requests with `X-Cadry-No-AI: 1` skip Claude (honoured only with `ALLOW_UNSIGNED_INIT_DATA=true`). Playwright and `test/api.test.ts` send it, so suites are free and deterministic; AI screens are covered through their fallback/error states.
- API: `npm test` in `apps/api` = `go test ./...` + the HTTP contract tests (`test/api.test.ts`, vitest, against the running dev API). Go tests sit next to the code; the ones in `internal/app` use the dev Postgres and S3 (skipped when they're down) and drive the bot with synthetic updates against an in-process fake Bot API (`main_test.go`), file downloads served from `samples/`. `internal/ai` tests check the Claude request shape against a fake Anthropic server, so they cost nothing.
- Web: `npm run test:e2e` in `apps/web` (Playwright, Chromium only). Serial, shared dev account (Savva, reset through `POST /api/onboarding/dev-reset`), projects `pixel` (mini app), `desktop` (1440px, workspace only: `e2e/hr.spec.ts`) and `narrow` (320px, both); every page load asserts no horizontal overflow. Screenshots land in `e2e/screenshots/` (gitignored) — read them to review the UI.
- `npm run media:seed` in `apps/api` uploads the sample video note the dev-verify shortcut points at.
- Run `npm run check-types`, `npm test` and `npm run test:e2e` before pushing.

## Shared types

`@cadry/types` is TypeScript for the web; the Go API keeps its own copy of the JSON shapes and constants in `internal/types` (`Opt[T]` + `omitzero` for fields that are absent, null or set). A changed plan table, `LEGAL_VERSION`, report reason or response field has to change in both. The contract tests catch drift: they compare `/api/billing` limits for every plan with `PLAN_LIMITS` and send `LEGAL_VERSION` from the package.

## Commands

```bash
npm run dev                       # both apps (the API rebuilds on change through air)
npm run dev -- --filter=web       # or api
npm run check-types               # tsc for the web, go vet for the API
cd apps/api && npm run db:seed
cd apps/api && go run ./cmd/reparseresumes -dry   # compare stored resume text with a fresh extraction
docker compose up -d              # postgres :5435, SeaweedFS S3 :9004 (compose project: cadry-miniapp)
```

## Environment

See `apps/api/.env.example`; the API reads `apps/api/.env` in dev (real environment variables win). Production is `NODE_ENV=production` or `APP_ENV=production` (the Docker image sets the latter); the image is one static binary on distroless and applies migrations on start. In dev `ALLOW_UNSIGNED_INIT_DATA=true` lets the browser run with a mocked Telegram user (Savva, `telegramId=1`); the bot only starts when `TELEGRAM_BOT_TOKEN` is set. Production requires the bot token, `WEBAPP_URL` (https) and refuses unsigned initData.
