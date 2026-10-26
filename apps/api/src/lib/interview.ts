import type { InterviewAnswer, Language } from "@cadry/types";
import { db } from "./db.js";
import { downloadFromS3, keyFromMediaUrl } from "./s3.js";
import { transcribe } from "./ai/transcribe.js";
import { onNewApplication } from "./applicantScoring.js";

/** An unfinished interview is dropped after this long; a new video note updates the profile again */
export const INTERVIEW_TTL_MS = 24 * 60 * 60 * 1000;

/** The application whose questions the user is answering in the bot right now, if any */
export async function findActiveInterview(userId: string) {
  return db.vacancyApplication.findFirst({
    where: { userId, status: "interview", updatedAt: { gt: new Date(Date.now() - INTERVIEW_TTL_MS) } },
    orderBy: { updatedAt: "desc" },
    include: {
      vacancy: { select: { id: true, title: true, questions: true } },
      answers: { select: { questionIndex: true } },
    },
  });
}

/**
 * Start (or restart) answering a vacancy's questions. One interview at a time:
 * starting another drops the unfinished one.
 */
export async function startInterview(vacancyId: string, userId: string) {
  return db.$transaction(async (tx) => {
    await tx.vacancyApplication.deleteMany({ where: { userId, status: "interview", vacancyId: { not: vacancyId } } });
    const application = await tx.vacancyApplication.upsert({
      where: { vacancyId_userId: { vacancyId, userId } },
      create: { vacancyId, userId, status: "interview" },
      update: { status: "interview" },
    });
    // Restarting begins from the first question
    await tx.interviewAnswer.deleteMany({ where: { applicationId: application.id } });
    return application;
  });
}

/** Store the answer to the next question; returns the index of the question after it, or null when done */
export async function saveAnswer(
  applicationId: string,
  questionIndex: number,
  total: number,
  video: { videoUrl: string; thumbUrl: string | null; duration: number },
): Promise<number | null> {
  await db.interviewAnswer.upsert({
    where: { applicationId_questionIndex: { applicationId, questionIndex } },
    create: { applicationId, questionIndex, ...video },
    update: { ...video, transcript: null },
  });
  // Touch the application so the 24h window counts from the last answer
  await db.vacancyApplication.update({ where: { id: applicationId }, data: { updatedAt: new Date() } });
  return questionIndex + 1 < total ? questionIndex + 1 : null;
}

/** Send the application to the owner: count it, transcribe the answers, then score and notify */
export async function submitInterview(applicationId: string, aiAllowed: boolean): Promise<void> {
  const application = await db.$transaction(async (tx) => {
    const app = await tx.vacancyApplication.update({
      where: { id: applicationId },
      data: { status: "submitted" },
      include: { user: { select: { language: true } } },
    });
    await tx.vacancy.update({ where: { id: app.vacancyId }, data: { applicationCount: { increment: 1 } } });
    return app;
  });

  if (aiAllowed) await transcribeAnswers(applicationId, application.user.language === "ru" ? "ru" : "en");
  await onNewApplication(application.vacancyId, application.userId, aiAllowed);
}

/** Transcribe every answer that has no transcript yet. Answers are short, so they go in parallel. */
export async function transcribeAnswers(applicationId: string, language: Language): Promise<void> {
  const answers = await db.interviewAnswer.findMany({ where: { applicationId, transcript: null } });
  await Promise.all(
    answers.map(async (a) => {
      const key = keyFromMediaUrl(a.videoUrl);
      if (!key) return;
      const text = await transcribe(await downloadFromS3(key), language);
      if (text !== null) await db.interviewAnswer.update({ where: { id: a.id }, data: { transcript: text } });
    }),
  );
}

/** Answers of submitted applications, keyed by application id, with the question text */
export async function answersFor(applicationIds: string[], questionsByApp: Map<string, string[]>) {
  const rows = await db.interviewAnswer.findMany({
    where: { applicationId: { in: applicationIds } },
    orderBy: { questionIndex: "asc" },
  });
  const byApp = new Map<string, InterviewAnswer[]>();
  for (const r of rows) {
    const list = byApp.get(r.applicationId) ?? [];
    list.push({
      questionIndex: r.questionIndex,
      question: questionsByApp.get(r.applicationId)?.[r.questionIndex] ?? "",
      videoUrl: r.videoUrl,
      thumbUrl: r.thumbUrl,
      duration: r.duration,
      transcript: r.transcript,
    });
    byApp.set(r.applicationId, list);
  }
  return byApp;
}

/** Answers as text for Claude: what the candidate said to each question */
export function describeAnswers(answers: InterviewAnswer[]): string | null {
  const said = answers.filter((a) => a.transcript);
  if (said.length === 0) return null;
  return said.map((a) => `Q: ${a.question}\nA: ${a.transcript}`).join("\n");
}
