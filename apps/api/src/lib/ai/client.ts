import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { Context } from "hono";
import type { z } from "zod";
import type { Language, Plan, User } from "@cadry/types";
import { env } from "../env.js";

/** Each plan ranks and analyses with its own model: cheaper for free, sharper for Max. */
export const PLAN_MODELS: Record<Plan, string> = {
  free: "claude-haiku-5-5",
  pro: "claude-sonnet-5-5",
  max: "claude-opus-5-5",
};

export type Effort = "low" | "medium" | "high";

let client: Anthropic | null = null;

/**
 * AI runs when a key is configured. Dev test runs send X-Cadry-No-AI so the
 * suites stay deterministic and free; the header is ignored outside dev.
 */
export function isAiEnabled(c?: Context): boolean {
  if (!process.env.ANTHROPIC_API_KEY) return false;
  if (c && env.allowUnsignedInitData && c.req.header("X-Cadry-No-AI") === "1") return false;
  return true;
}

function getClient(): Anthropic {
  client ??= new Anthropic();
  return client;
}

export function replyLanguage(language: Language): string {
  return language === "ru" ? "Russian" : "English";
}

/**
 * One structured-output request. Returns null when the model declines or the
 * output doesn't match the schema, so callers can fall back gracefully.
 */
export async function askStructured<S extends z.ZodType>(opts: {
  plan: Plan;
  system: string;
  prompt: string;
  schema: S;
  effort?: Effort;
}): Promise<z.infer<S> | null> {
  const response = await getClient().messages.parse({
    model: PLAN_MODELS[opts.plan],
    max_tokens: 16000,
    output_config: { effort: opts.effort ?? "low", format: zodOutputFormat(opts.schema) },
    system: opts.system,
    messages: [{ role: "user", content: opts.prompt }],
  });
  if (response.stop_reason === "refusal") return null;
  return (response.parsed_output as z.infer<S> | null) ?? null;
}

/** Plain-text profile for prompts. resumeChars caps the resume (null = whole resume). */
export function describeCandidate(user: User, resumeChars: number | null): string {
  const resume = user.resumeText?.replace(/\s+/g, " ").trim();
  const resumePart = resume ? (resumeChars === null ? resume : resume.slice(0, resumeChars)) : null;
  return [
    `id: ${user.id}`,
    `name: ${user.name ?? user.tgFirstName}`,
    `title: ${user.title}`,
    `experience: ${user.experience} years`,
    `location: ${user.location}`,
    `availability: ${user.availability}`,
    `skills: ${user.skills.join(", ")}`,
    user.bio && `bio: ${user.bio}`,
    resumePart && `${resumeChars === null ? "resume" : "resume excerpt"}: ${resumePart}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export const clampScore = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
