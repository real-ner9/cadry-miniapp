import { Hono } from "hono";
import type { ApiResponse, VacancyApplicant } from "@cadry/types";
import { db } from "../lib/db.js";
import { visibleVacancy } from "../lib/moderation.js";
import { authMiddleware } from "../middleware/auth.js";
import { searchUsers } from "../lib/searchEngine.js";
import { toUserSummary, userSummarySelect } from "../lib/mappers.js";
import { shortlistStagesFor } from "../lib/shortlist.js";
import { isAiEnabled } from "../lib/ai/client.js";
import { onNewApplication, scoreUnscoredApplicants } from "../lib/applicantScoring.js";

type AuthEnv = { Variables: { userId: string } };

export const applicationRoutes = new Hono<AuthEnv>();

// POST /api/vacancies/:id/apply — toggle apply / unapply
applicationRoutes.post("/apply", authMiddleware, async (c) => {
  const vacancyId = c.req.param("id") as string;
  const userId = c.get("userId");

  const vacancy = await db.vacancy.findFirst({ where: { id: vacancyId, ...visibleVacancy }, select: { userId: true } });
  if (!vacancy) return c.json<ApiResponse>({ success: false, error: "Vacancy not found" }, 404);
  if (vacancy.userId === userId) {
    return c.json<ApiResponse>({ success: false, error: "Cannot apply to your own vacancy" }, 400);
  }

  const result = await db.$transaction(async (tx) => {
    const existing = await tx.vacancyApplication.findUnique({
      where: { vacancyId_userId: { vacancyId, userId } },
    });

    if (existing) {
      await tx.vacancyApplication.delete({ where: { id: existing.id } });
      const v = await tx.vacancy.update({
        where: { id: vacancyId },
        data: { applicationCount: { decrement: 1 } },
      });
      return { applied: false, applicationCount: Math.max(0, v.applicationCount) };
    }
    await tx.vacancyApplication.create({ data: { vacancyId, userId } });
    const v = await tx.vacancy.update({
      where: { id: vacancyId },
      data: { applicationCount: { increment: 1 } },
    });
    return { applied: true, applicationCount: v.applicationCount };
  });

  if (result.applied) {
    // Scoring and the owner's bot message run after the response; applying stays instant
    const aiAllowed = isAiEnabled(c);
    void onNewApplication(vacancyId, userId, aiAllowed).catch((err) => console.error("New application follow-up failed:", err));
  }

  return c.json<ApiResponse<{ applied: boolean; applicationCount: number }>>({ success: true, data: result });
});

// GET /api/vacancies/:id/applicants?q= — list applicants (vacancy owner only)
applicationRoutes.get("/applicants", authMiddleware, async (c) => {
  const vacancyId = c.req.param("id") as string;
  const userId = c.get("userId");
  const query = c.req.query("q");

  const vacancy = await db.vacancy.findUnique({
    where: { id: vacancyId },
    select: { id: true, userId: true, title: true, description: true },
  });
  if (!vacancy) return c.json<ApiResponse>({ success: false, error: "Vacancy not found" }, 404);
  if (vacancy.userId !== userId) return c.json<ApiResponse>({ success: false, error: "Forbidden" }, 403);

  // Applicants from before the owner upgraded (or whose scoring failed) get scored on first open
  if (isAiEnabled(c)) {
    await scoreUnscoredApplicants(vacancy).catch((err) => console.error("Applicant scoring failed:", err));
  }

  const applications = await db.vacancyApplication.findMany({
    where: { vacancyId, user: { hiddenAt: null } },
    include: {
      user: {
        select: { ...userSummarySelect, bio: true, experience: true, availability: true, resumeText: true },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const stages = await shortlistStagesFor(
    userId,
    applications.map((a) => a.userId),
  );

  // Score applicants against the vacancy itself (plus an optional refinement query)
  const scoringQuery = [query, vacancy.title, vacancy.description].filter(Boolean).join(" ");
  const scored = searchUsers(
    applications.map((a) => a.user),
    scoringQuery,
  );
  const scoreMap = new Map(scored.map((s) => [s.user.id, s]));

  const applicants: VacancyApplicant[] = applications
    .map((app) => {
      const s = scoreMap.get(app.userId);
      const aiScored = app.aiScore !== null;
      return {
        userId: app.userId,
        appliedAt: app.createdAt.toISOString(),
        score: aiScored ? app.aiScore! : (s?.score ?? 0),
        matchReason: aiScored ? (app.aiReason ?? "") : (s?.matchReason ?? ""),
        aiScored,
        user: {
          ...toUserSummary(app.user, stages.get(app.userId) ?? null),
          experience: app.user.experience,
          availability: app.user.availability,
        },
      };
    })
    .sort((a, b) => b.score - a.score);

  return c.json<ApiResponse<{ applicants: VacancyApplicant[] }>>({ success: true, data: { applicants } });
});

// GET /api/vacancies/:id/applied — has the current user applied?
applicationRoutes.get("/applied", authMiddleware, async (c) => {
  const vacancyId = c.req.param("id") as string;
  const application = await db.vacancyApplication.findUnique({
    where: { vacancyId_userId: { vacancyId, userId: c.get("userId") } },
    select: { id: true },
  });
  return c.json<ApiResponse<{ applied: boolean }>>({ success: true, data: { applied: application !== null } });
});
