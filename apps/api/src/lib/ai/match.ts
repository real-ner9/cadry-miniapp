import { z } from "zod";
import type { Language, MatchDetails, Plan, User } from "@cadry/types";
import { planHas } from "@cadry/types";
import { askStructured, clampScore, describeCandidate, replyLanguage } from "./client.js";

/** Candidates sent to Claude per search; the keyword scorer picks who makes the cut */
export const AI_POOL_SIZE = 40;
/** Enough of a resume to judge fit without paying for whole CVs on every search */
const RESUME_CHARS = 1500;

const SYSTEM = `You rank job candidates for a recruiter on a hiring platform.
You get the recruiter's request (free text, or a vacancy description) and a list of candidate profiles.
Judge real fit: role and seniority, skills including close equivalents (Next.js implies React, Postgres is SQL),
years of experience, location and availability when the request mentions them. Do not reward keyword overlap alone.
Give each candidate a score from 0 to 100 and a one-sentence reason naming concrete evidence from the profile, no filler.
The reason is shown to the recruiter in the app. Order the result best first.`;

const ONLY_FITS = "Return only candidates who are a plausible fit; leave out clear mismatches.";
const SCORE_ALL = "Return every candidate, including weak fits, so the recruiter sees all of them scored.";
const ANSWERS = `Some candidates answered the vacancy's questions in short video notes; you get the speech-to-text.
Weigh what they said: whether they answered the question, concrete examples, clarity. Transcripts may contain
recognition errors and spoken filler; don't penalise those, and never guess at appearance, age, accent or origin.`;
const DETAILED =
  'Also give "risks": the main concern or gap for this role in one short sentence, and "askAbout": the one thing to clarify in an interview.';

const BaseMatch = z.object({ id: z.string(), score: z.number(), reason: z.string() });
const BaseSchema = z.object({ matches: z.array(BaseMatch) });
const DetailedSchema = z.object({
  matches: z.array(BaseMatch.extend({ risks: z.string(), askAbout: z.string() })),
});

export interface AiMatch {
  id: string;
  score: number;
  reason: string;
  details?: MatchDetails;
}

/**
 * Ask Claude to rank candidates against a request with the viewer's plan model.
 * Returns null when the model declines, so the caller can fall back to keywords.
 */
export async function rankCandidates(
  query: string,
  candidates: User[],
  opts: {
    plan: Plan;
    language: Language;
    scoreAll?: boolean;
    /** Extra text per candidate id: their interview answers */
    answers?: Map<string, string>;
  },
): Promise<AiMatch[] | null> {
  if (candidates.length === 0) return [];

  const detailed = planHas(opts.plan, "detailedReasons");
  const profiles = candidates
    .map((u) => {
      const said = opts.answers?.get(u.id);
      return describeCandidate(u, RESUME_CHARS) + (said ? `\ninterview answers (speech-to-text):\n${said}` : "");
    })
    .join("\n\n---\n\n");
  const system = [SYSTEM, opts.scoreAll ? SCORE_ALL : ONLY_FITS, opts.answers?.size ? ANSWERS : "", detailed ? DETAILED : ""]
    .filter(Boolean)
    .join("\n");
  const prompt = `<candidates>\n${profiles}\n</candidates>\n\n<request>\n${query}\n</request>\n\nWrite all text in ${replyLanguage(opts.language)}.`;

  const parsed = detailed
    ? await askStructured({ plan: opts.plan, system, prompt, schema: DetailedSchema })
    : await askStructured({ plan: opts.plan, system, prompt, schema: BaseSchema });
  if (!parsed) return null;

  const known = new Set(candidates.map((c) => c.id));
  const list: { id: string; score: number; reason: string; risks?: string; askAbout?: string }[] = parsed.matches;
  return list
    .filter((m) => known.has(m.id))
    .map((m) => ({
      id: m.id,
      score: clampScore(m.score),
      reason: m.reason,
      ...(m.risks !== undefined && { details: { risks: m.risks, askAbout: m.askAbout ?? "" } }),
    }));
}
