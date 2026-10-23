import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { Language, User } from "@cadry/types";

const MODEL = "claude-opus-5-5";
/** Candidates sent to Claude per search; the keyword scorer picks who makes the cut */
export const AI_POOL_SIZE = 40;
/** Enough of a resume to judge fit without paying for whole CVs on every search */
const RESUME_CHARS = 1500;

const SYSTEM = `You rank job candidates for a recruiter on a hiring platform.
You get the recruiter's request (free text, or a vacancy description) and a list of candidate profiles.
For every candidate who is a plausible fit, return their id, a score from 0 to 100 and a one-sentence reason.
Judge real fit: role and seniority, skills including close equivalents (Next.js implies React, Postgres is SQL),
years of experience, location and availability when the request mentions them. Do not reward keyword overlap alone.
Leave out candidates who clearly do not fit. Order the result best first.
The reason is shown to the recruiter in the app: name the concrete evidence from the profile, no filler.`;

const MatchSchema = z.object({
  matches: z.array(
    z.object({
      id: z.string(),
      score: z.number(),
      reason: z.string(),
    }),
  ),
});

export interface AiMatch {
  id: string;
  score: number;
  reason: string;
}

let client: Anthropic | null = null;

export function isAiMatchEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

function getClient(): Anthropic {
  client ??= new Anthropic();
  return client;
}

function describe(user: User): string {
  const resume = user.resumeText?.replace(/\s+/g, " ").trim().slice(0, RESUME_CHARS);
  return [
    `id: ${user.id}`,
    `name: ${user.name ?? user.tgFirstName}`,
    `title: ${user.title}`,
    `experience: ${user.experience} years`,
    `location: ${user.location}`,
    `availability: ${user.availability}`,
    `skills: ${user.skills.join(", ")}`,
    user.bio && `bio: ${user.bio}`,
    resume && `resume excerpt: ${resume}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * Asks Claude to rank candidates against a request. Returns null when the
 * model declines, so the caller can fall back to keyword scoring.
 */
export async function rankCandidates(query: string, candidates: User[], language: Language): Promise<AiMatch[] | null> {
  if (candidates.length === 0) return [];

  const profiles = candidates.map(describe).join("\n\n---\n\n");
  const replyLanguage = language === "ru" ? "Russian" : "English";

  const response = await getClient().messages.parse({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: "low", format: zodOutputFormat(MatchSchema) },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: `<candidates>\n${profiles}\n</candidates>\n\n<request>\n${query}\n</request>\n\nWrite the reasons in ${replyLanguage}.`,
      },
    ],
  });

  if (response.stop_reason === "refusal" || !response.parsed_output) return null;

  const known = new Set(candidates.map((c) => c.id));
  return response.parsed_output.matches
    .filter((m) => known.has(m.id))
    .map((m) => ({ ...m, score: Math.max(0, Math.min(100, Math.round(m.score))) }));
}
