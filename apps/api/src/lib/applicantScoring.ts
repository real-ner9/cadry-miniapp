import { planHas } from "@cadry/types";
import { db } from "./db.js";
import { toUser } from "./mappers.js";
import { getAiViewer } from "./plans.js";
import { AI_POOL_SIZE, rankCandidates } from "./ai/match.js";
import { answersFor, describeAnswers } from "./interview.js";
import { notifyUser } from "../bot/bot.js";
import { botMessages } from "../bot/messages.js";

interface VacancyRef {
  id: string;
  title: string;
  description: string;
  userId: string;
  questions: string[];
}

const roleText = (v: VacancyRef) => `${v.title}\n\n${v.description}`;

/**
 * Score a vacancy's applicants that Claude hasn't scored yet (applicant
 * scoring feature) and store the result, so each applicant costs one ranking.
 * No-op when the owner's plan doesn't include the feature.
 */
export async function scoreUnscoredApplicants(vacancy: VacancyRef): Promise<void> {
  const { plan, language } = await getAiViewer(vacancy.userId);
  if (!planHas(plan, "applicantScoring")) return;

  const pending = await db.vacancyApplication.findMany({
    where: { vacancyId: vacancy.id, status: "submitted", aiScore: null },
    include: { user: true },
    orderBy: { createdAt: "asc" },
    take: AI_POOL_SIZE,
  });
  if (pending.length === 0) return;

  const answers = await answersFor(
    pending.map((a) => a.id),
    new Map(pending.map((a) => [a.id, vacancy.questions])),
  );
  const said = new Map<string, string>();
  for (const a of pending) {
    const text = describeAnswers(answers.get(a.id) ?? []);
    if (text) said.set(a.userId, text);
  }

  const matches = await rankCandidates(
    roleText(vacancy),
    pending.map((a) => toUser(a.user)),
    { plan, language, scoreAll: true, answers: said },
  );
  if (!matches) return;

  const byUser = new Map(matches.map((m) => [m.id, m]));
  await db.$transaction(
    pending.map((a) => {
      const m = byUser.get(a.userId);
      // A candidate Claude left out despite "score everyone" is a non-fit
      return db.vacancyApplication.update({
        where: { id: a.id },
        data: { aiScore: m?.score ?? 0, aiReason: m?.reason ?? "" },
      });
    }),
  );
}

/**
 * Tell the vacancy owner about a new applicant in the bot chat. On plans with
 * applicant scoring the message carries Claude's score and reason.
 */
export async function onNewApplication(vacancyId: string, applicantId: string, aiAllowed: boolean): Promise<void> {
  const vacancy = await db.vacancy.findUnique({
    where: { id: vacancyId },
    include: { user: { select: { telegramId: true, language: true } } },
  });
  const applicant = await db.user.findUnique({ where: { id: applicantId }, select: { name: true, tgFirstName: true } });
  if (!vacancy || !applicant) return;

  const name = applicant.name ?? applicant.tgFirstName;
  if (aiAllowed) await scoreUnscoredApplicants(vacancy);

  const application = await db.vacancyApplication.findUnique({
    where: { vacancyId_userId: { vacancyId, userId: applicantId } },
    select: { aiScore: true, aiReason: true },
  });
  const scored = application?.aiScore != null && !!application.aiReason;

  await notifyUser(
    vacancy.user,
    (lang) =>
      scored
        ? botMessages[lang].newApplicantScored(name, vacancy.title, application!.aiScore!, application!.aiReason!)
        : botMessages[lang].newApplicant(name, vacancy.title),
    { label: "openApplicants", path: `/?tab=people&vacancy=${vacancyId}` },
  );
}
