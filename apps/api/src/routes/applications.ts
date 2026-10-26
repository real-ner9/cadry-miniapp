import { Hono } from "hono";
import type { ApiResponse, ApplicationStatus, ApplyResult, VacancyApplicant } from "@cadry/types";
import { db } from "../lib/db.js";
import { visibleVacancy } from "../lib/moderation.js";
import { authMiddleware } from "../middleware/auth.js";
import { searchUsers } from "../lib/searchEngine.js";
import { toUserSummary, userSummarySelect } from "../lib/mappers.js";
import { shortlistStagesFor } from "../lib/shortlist.js";
import { isAiEnabled } from "../lib/ai/client.js";
import { onNewApplication, scoreUnscoredApplicants } from "../lib/applicantScoring.js";
import { answersFor, saveAnswer, startInterview, submitInterview } from "../lib/interview.js";
import { mediaUrl } from "../lib/s3.js";
import { env } from "../lib/env.js";
import { sendInterviewQuestion } from "../bot/bot.js";

type AuthEnv = { Variables: { userId: string } };

export const applicationRoutes = new Hono<AuthEnv>();

// POST /api/vacancies/:id/apply — apply, or withdraw an application / unfinished interview.
// A vacancy with questions starts an interview: the bot asks them and the
// application reaches the owner once every question has a video-note answer.
applicationRoutes.post("/apply", authMiddleware, async (c) => {
  const vacancyId = c.req.param("id") as string;
  const userId = c.get("userId");

  const vacancy = await db.vacancy.findFirst({
    where: { id: vacancyId, ...visibleVacancy },
    select: { userId: true, title: true, questions: true, applicationCount: true },
  });
  if (!vacancy) return c.json<ApiResponse>({ success: false, error: "Vacancy not found" }, 404);
  if (vacancy.userId === userId) {
    return c.json<ApiResponse>({ success: false, error: "Cannot apply to your own vacancy" }, 400);
  }

  const existing = await db.vacancyApplication.findUnique({ where: { vacancyId_userId: { vacancyId, userId } } });
  if (existing) {
    const applicationCount = await db.$transaction(async (tx) => {
      await tx.vacancyApplication.delete({ where: { id: existing.id } });
      if (existing.status !== "submitted") return vacancy.applicationCount;
      const v = await tx.vacancy.update({ where: { id: vacancyId }, data: { applicationCount: { decrement: 1 } } });
      return Math.max(0, v.applicationCount);
    });
    return c.json<ApiResponse<ApplyResult>>({ success: true, data: { applied: false, applicationCount } });
  }

  if (vacancy.questions.length > 0) {
    const user = await db.user.findUniqueOrThrow({ where: { id: userId }, select: { telegramId: true, language: true } });
    await startInterview(vacancyId, userId);
    await sendInterviewQuestion(user, vacancy.title, vacancy.questions, 0).catch((err) =>
      console.error("[apply] could not send the first question:", err),
    );
    return c.json<ApiResponse<ApplyResult>>({
      success: true,
      data: {
        applied: false,
        applicationCount: vacancy.applicationCount,
        interview: { botUrl: env.botUsername ? `https://t.me/${env.botUsername}` : null, questions: vacancy.questions.length },
      },
    });
  }

  const v = await db.$transaction(async (tx) => {
    await tx.vacancyApplication.create({ data: { vacancyId, userId } });
    return tx.vacancy.update({ where: { id: vacancyId }, data: { applicationCount: { increment: 1 } } });
  });
  // Scoring and the owner's bot message run after the response; applying stays instant
  const aiAllowed = isAiEnabled(c);
  void onNewApplication(vacancyId, userId, aiAllowed).catch((err) => console.error("New application follow-up failed:", err));

  return c.json<ApiResponse<ApplyResult>>({ success: true, data: { applied: true, applicationCount: v.applicationCount } });
});

// POST /api/vacancies/:id/interview/remind — resend the next unanswered question and
// return the bot link, for "continue in the bot" after the user left the chat
applicationRoutes.post("/interview/remind", authMiddleware, async (c) => {
  const vacancyId = c.req.param("id") as string;
  const userId = c.get("userId");
  const application = await db.vacancyApplication.findUnique({
    where: { vacancyId_userId: { vacancyId, userId } },
    include: {
      vacancy: { select: { title: true, questions: true } },
      answers: { select: { questionIndex: true } },
      user: { select: { telegramId: true, language: true } },
    },
  });
  if (application?.status !== "interview") {
    return c.json<ApiResponse>({ success: false, error: "No open interview" }, 404);
  }
  const answered = new Set(application.answers.map((a) => a.questionIndex));
  const next = application.vacancy.questions.findIndex((_, i) => !answered.has(i));
  // Keep the 24h window open from the moment they came back
  await db.vacancyApplication.update({ where: { id: application.id }, data: { updatedAt: new Date() } });
  if (next >= 0) {
    await sendInterviewQuestion(application.user, application.vacancy.title, application.vacancy.questions, next).catch((err) =>
      console.error("[apply] could not resend the question:", err),
    );
  }
  return c.json<ApiResponse<{ botUrl: string | null }>>({
    success: true,
    data: { botUrl: env.botUsername ? `https://t.me/${env.botUsername}` : null },
  });
});

// POST /api/vacancies/:id/dev-answers { transcripts? } — dev only: answer the viewer's
// open interview with the sample video note, as if recorded in the bot
applicationRoutes.post("/dev-answers", authMiddleware, async (c) => {
  if (!env.allowUnsignedInitData) return c.json<ApiResponse>({ success: false, error: "Not found" }, 404);
  const vacancyId = c.req.param("id") as string;
  const application = await db.vacancyApplication.findUnique({
    where: { vacancyId_userId: { vacancyId, userId: c.get("userId") } },
    include: { vacancy: { select: { questions: true } } },
  });
  if (application?.status !== "interview") {
    return c.json<ApiResponse>({ success: false, error: "No open interview" }, 400);
  }
  const body = await c.req.json<{ transcripts?: string[] }>().catch(() => ({}) as { transcripts?: string[] });
  const total = application.vacancy.questions.length;
  for (let i = 0; i < total; i++) {
    await saveAnswer(application.id, i, total, {
      videoUrl: mediaUrl("samples/dev-video-note.mp4"),
      thumbUrl: mediaUrl("samples/dev-video-note.jpg"),
      duration: 12,
    });
    const transcript = body.transcripts?.[i];
    if (transcript) {
      await db.interviewAnswer.update({
        where: { applicationId_questionIndex: { applicationId: application.id, questionIndex: i } },
        data: { transcript },
      });
    }
  }
  await submitInterview(application.id, isAiEnabled(c));
  return c.json<ApiResponse<null>>({ success: true, data: null });
});

// GET /api/vacancies/:id/applicants?q= — list applicants (vacancy owner only)
applicationRoutes.get("/applicants", authMiddleware, async (c) => {
  const vacancyId = c.req.param("id") as string;
  const userId = c.get("userId");
  const query = c.req.query("q");

  const vacancy = await db.vacancy.findUnique({
    where: { id: vacancyId },
    select: { id: true, userId: true, title: true, description: true, questions: true },
  });
  if (!vacancy) return c.json<ApiResponse>({ success: false, error: "Vacancy not found" }, 404);
  if (vacancy.userId !== userId) return c.json<ApiResponse>({ success: false, error: "Forbidden" }, 403);

  // Applicants from before the owner upgraded (or whose scoring failed) get scored on first open
  if (isAiEnabled(c)) {
    await scoreUnscoredApplicants(vacancy).catch((err) => console.error("Applicant scoring failed:", err));
  }

  const applications = await db.vacancyApplication.findMany({
    // Unfinished interviews aren't applications yet
    where: { vacancyId, status: "submitted", user: { hiddenAt: null } },
    include: {
      user: {
        select: { ...userSummarySelect, bio: true, experience: true, availability: true, resumeText: true },
      },
    },
    orderBy: { createdAt: "asc" },
  });

  const answers = await answersFor(
    applications.map((a) => a.id),
    new Map(applications.map((a) => [a.id, vacancy.questions])),
  );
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
        answers: answers.get(app.id) ?? [],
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

// GET /api/vacancies/:id/applied — the viewer's application: sent, or an interview in progress
applicationRoutes.get("/applied", authMiddleware, async (c) => {
  const vacancyId = c.req.param("id") as string;
  const application = await db.vacancyApplication.findUnique({
    where: { vacancyId_userId: { vacancyId, userId: c.get("userId") } },
    select: { status: true },
  });
  const status = (application?.status as ApplicationStatus | undefined) ?? null;
  return c.json<ApiResponse<{ applied: boolean; status: ApplicationStatus | null }>>({
    success: true,
    data: { applied: status === "submitted", status },
  });
});
