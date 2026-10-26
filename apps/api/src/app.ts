import { Hono } from "hono";
import { logger } from "hono/logger";
import { cors } from "hono/cors";
import type { ApiResponse } from "@cadry/types";
import { env } from "./lib/env.js";
import { authRoutes } from "./routes/auth.js";
import { onboardingRoutes } from "./routes/onboarding.js";
import { telegramRoutes } from "./routes/telegram.js";
import { userRoutes } from "./routes/users.js";
import { profileRoutes } from "./routes/profile.js";
import { uploadRoutes } from "./routes/upload.js";
import { searchRoutes } from "./routes/search.js";
import { searchPeopleRoutes } from "./routes/searchPeople.js";
import { searchVacanciesRoutes } from "./routes/searchVacancies.js";
import { vacancyRoutes } from "./routes/vacancies.js";
import { applicationRoutes } from "./routes/applications.js";
import { shortlistRoutes } from "./routes/shortlist.js";
import { billingRoutes } from "./routes/billing.js";
import { aiRoutes } from "./routes/ai.js";
import { savedSearchRoutes } from "./routes/savedSearches.js";
import { profileViewRoutes } from "./routes/profileViews.js";
import { mediaRoutes } from "./routes/media.js";
import { accountRoutes } from "./routes/account.js";
import { reportRoutes } from "./routes/reports.js";
import { webAuthRoutes } from "./routes/webAuth.js";

export const app = new Hono();

app.use("*", logger());

app.use(
  "*",
  cors({
    origin: env.corsOrigin,
    credentials: true,
  }),
);

// Security headers
app.use("*", async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  if (env.isProd) c.header("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
});

app.get("/", (c) => c.json<ApiResponse>({ success: true, data: { message: "Cadry Mini App API" } }));

app.get("/health", (c) =>
  c.json<ApiResponse>({ success: true, data: { status: "ok", timestamp: new Date().toISOString() } }),
);

app.route("/api/auth/web", webAuthRoutes);
app.route("/api/auth", authRoutes);
app.route("/api/onboarding", onboardingRoutes);
app.route("/api/telegram", telegramRoutes);
app.route("/api/users", userRoutes);
app.route("/api/me/profile", profileRoutes);
app.route("/api/upload", uploadRoutes);
app.route("/api/search/people", searchPeopleRoutes);
app.route("/api/search/vacancies", searchVacanciesRoutes);
app.route("/api/search", searchRoutes);
app.route("/api/vacancies/:id", applicationRoutes);
app.route("/api/vacancies", vacancyRoutes);
app.route("/api/shortlist", shortlistRoutes);
app.route("/api/billing", billingRoutes);
app.route("/api/ai", aiRoutes);
app.route("/api/saved-searches", savedSearchRoutes);
app.route("/api/me/views", profileViewRoutes);
app.route("/api/media", mediaRoutes);
app.route("/api/reports", reportRoutes);
app.route("/api/me", accountRoutes);

app.notFound((c) => c.json<ApiResponse>({ success: false, error: "Not found" }, 404));

app.onError((err, c) => {
  console.error("[api] unhandled error:", err);
  return c.json<ApiResponse>({ success: false, error: "Internal server error" }, 500);
});
