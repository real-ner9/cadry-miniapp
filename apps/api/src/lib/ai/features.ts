import { z } from "zod";
import type { CandidateAnalysis, CompareResult, Language, Plan, ProfileReview, User, VacancyDraft } from "@cadry/types";
import { askStructured, clampScore, describeCandidate, replyLanguage } from "./client.js";

/** Long resumes are rare; this only guards the prompt against a pathological PDF */
const FULL_RESUME_CHARS = 20000;
const COMPARE_RESUME_CHARS = 4000;

interface AiOpts {
  plan: Plan;
  language: Language;
}

const strings = z.array(z.string());

const AnalysisSchema = z.object({
  summary: z.string(),
  fitScore: z.number(),
  strengths: strings,
  risks: strings,
  inconsistencies: strings,
  interviewQuestions: strings,
  verdict: z.string(),
});

/** Max: a recruiter-grade read of one candidate, optionally against a role. */
export async function analyzeCandidate(
  candidate: User,
  role: string | null,
  opts: AiOpts,
): Promise<CandidateAnalysis | null> {
  const system = `You are a senior technical recruiter writing a candidate assessment for a hiring manager.
Base every point on the profile and resume; never invent facts. Be direct and specific.
- summary: two or three sentences on who this person is professionally.
- fitScore: 0-100 fit ${role ? "for the role" : "as a hire for their stated title and seniority"}.
- strengths, risks: three to five short points each.
- inconsistencies: places where the stated title, years of experience, skills and resume disagree (empty if none).
- interviewQuestions: five questions that probe the risks and verify the claims, specific to this person.
- verdict: one sentence recommendation.`;
  const prompt = [
    `<candidate>\n${describeCandidate(candidate, FULL_RESUME_CHARS)}\n</candidate>`,
    role && `<role>\n${role}\n</role>`,
    `Write all text in ${replyLanguage(opts.language)}.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const parsed = await askStructured({ plan: opts.plan, system, prompt, schema: AnalysisSchema, effort: "medium" });
  return parsed && { ...parsed, fitScore: clampScore(parsed.fitScore) };
}

const CompareSchema = z.object({
  ranking: z.array(z.object({ userId: z.string(), rank: z.number(), summary: z.string() })),
  recommendation: z.string(),
});

/** Max: side-by-side comparison of 2-4 candidates with a pick. */
export async function compareCandidates(
  candidates: User[],
  role: string | null,
  opts: AiOpts,
): Promise<CompareResult | null> {
  const system = `You compare shortlisted candidates for a hiring manager and recommend whom to move forward.
Rank every candidate (1 = best). For each, a two-sentence summary of how they stack up against the others:
what they bring and what they lack. Then a recommendation of two or three sentences naming who to pick and why.
Base everything on the profiles; never invent facts.`;
  const profiles = candidates.map((u) => describeCandidate(u, COMPARE_RESUME_CHARS)).join("\n\n---\n\n");
  const prompt = [
    `<candidates>\n${profiles}\n</candidates>`,
    role ? `<role>\n${role}\n</role>` : "There is no specific role: compare them as hires for their shared field.",
    `Use the candidate ids exactly as given. Write all text in ${replyLanguage(opts.language)}.`,
  ].join("\n\n");

  const parsed = await askStructured({ plan: opts.plan, system, prompt, schema: CompareSchema, effort: "medium" });
  if (!parsed) return null;
  const known = new Set(candidates.map((c) => c.id));
  return {
    ranking: parsed.ranking.filter((r) => known.has(r.userId)).sort((a, b) => a.rank - b.rank),
    recommendation: parsed.recommendation,
  };
}

const DraftSchema = z.object({
  title: z.string(),
  description: z.string(),
  type: z.enum(["fulltime", "parttime", "contract", "freelance"]),
  location: z.string(),
});

/** Max: turn a recruiter's rough brief into a vacancy post. */
export async function draftVacancy(brief: string, opts: AiOpts): Promise<VacancyDraft | null> {
  const system = `You write job vacancy posts for a Telegram hiring app from a recruiter's rough brief.
- title: the role, at most 80 characters, no emoji.
- description: plain text, no markdown headings or asterisks. Short intro, then sections for tasks,
  requirements, nice to have and conditions, each a heading line in the reply language followed by lines
  starting with "• ". Leave out a section the brief gives nothing for. At most 2500 characters.
  Keep only facts the brief gives or clearly implies; do not invent salary, company names or benefits.
- type: employment type; fulltime when the brief does not say.
- location: city or "Remote" as the brief says, empty string when not mentioned.`;
  const prompt = `<brief>\n${brief}\n</brief>\n\nWrite in ${replyLanguage(opts.language)}.`;
  const parsed = await askStructured({ plan: opts.plan, system, prompt, schema: DraftSchema, effort: "medium" });
  return (
    parsed && {
      ...parsed,
      title: parsed.title.slice(0, 120),
      description: parsed.description.slice(0, 5000),
      location: parsed.location.slice(0, 80),
    }
  );
}

const ReviewSchema = z.object({
  score: z.number(),
  summary: z.string(),
  strengths: strings,
  improvements: strings,
});

/** Candidates: how recruiters will see this profile and what to fix to show up in more searches. */
export async function reviewProfile(user: User, opts: AiOpts): Promise<ProfileReview | null> {
  const system = `You review a job seeker's profile on a hiring app where recruiters find people through AI search.
Recruiters see the title, skills, experience, location, bio and resume.
- score: 0-100 for how complete and convincing the profile is to a recruiter.
- summary: one or two sentences on how the profile comes across.
- strengths: two to four points.
- improvements: three to five concrete, actionable fixes in priority order (which field, what to write),
  e.g. a vague title, missing skills that the resume shows, an empty bio, experience that disagrees with the resume.
Address the person directly. Never invent experience they do not have.`;
  const prompt = `<profile>\n${describeCandidate(user, FULL_RESUME_CHARS)}\n</profile>\n\nWrite in ${replyLanguage(opts.language)}.`;
  const parsed = await askStructured({ plan: opts.plan, system, prompt, schema: ReviewSchema });
  return parsed && { ...parsed, score: clampScore(parsed.score) };
}
