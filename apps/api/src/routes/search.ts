import { createHash } from "crypto";
import { Hono } from "hono";
import type { ApiResponse, MatchDetails, SearchQuery, SearchResponse, SearchResult } from "@cadry/types";
import { db } from "../lib/db.js";
import { visibleUser } from "../lib/moderation.js";
import { applyFilters, searchUsers } from "../lib/searchEngine.js";
import { toUser } from "../lib/mappers.js";
import { optionalUserId } from "../lib/auth.js";
import { shortlistStagesFor } from "../lib/shortlist.js";
import { isAiEnabled } from "../lib/ai/client.js";
import { AI_POOL_SIZE, rankCandidates, type AiMatch } from "../lib/ai/match.js";
import { consumeAiUsage, getAiViewer, refundAiUsage } from "../lib/plans.js";
import { TtlCache } from "../lib/ttlCache.js";

export const searchRoutes = new Hono();

const MIN_SCORE = 25;

/**
 * Same request over the same candidates within 15 minutes reuses Claude's
 * ranking: recruiters re-run searches when switching tabs or vacancies.
 * Keyed by everything that changes the answer, so a profile edit misses.
 */
const rankingCache = new TtlCache<AiMatch[]>(15 * 60 * 1000);

interface Scored {
  user: ReturnType<typeof toUser>;
  score: number;
  matchReason: string;
  details?: MatchDetails;
}

// POST /api/search — AI candidate match (Claude ranking for signed-in users, keyword scoring otherwise)
searchRoutes.post("/", async (c) => {
  let body: SearchQuery;
  try {
    body = (await c.req.json()) as SearchQuery;
  } catch {
    return c.json<ApiResponse>({ success: false, error: "Invalid search request" }, 400);
  }
  const { query, filters, vacancyId } = body;
  const viewerId = optionalUserId(c.req.header("Authorization"));
  const startTime = Date.now();

  // When a vacancy is selected, fold its description into the query so
  // scoring reflects the actual role
  let effectiveQuery = query ?? "";
  if (vacancyId) {
    const vacancy = await db.vacancy.findUnique({
      where: { id: vacancyId },
      select: { description: true, title: true },
    });
    if (vacancy) {
      effectiveQuery = effectiveQuery
        ? `${effectiveQuery} ${vacancy.title} ${vacancy.description}`
        : `${vacancy.title} ${vacancy.description}`;
    }
  }

  const rows = await db.user.findMany({ where: visibleUser });
  const users = rows.map((r) => toUser(r));

  const keywordScored = searchUsers(users, effectiveQuery, filters);
  let scoredUsers: Scored[] = keywordScored.filter((su) => su.score >= MIN_SCORE);
  let ranking: SearchResponse["ranking"] = "keyword";
  let aiLimitReached = false;

  if (viewerId && isAiEnabled(c) && effectiveQuery.trim()) {
    const { plan, language } = await getAiViewer(viewerId);

    // Keyword score decides who reaches Claude when there are more
    // candidates than fit in one request; zero-score users still qualify.
    const keywordScore = new Map(keywordScored.map((su) => [su.user.id, su.score]));
    const pool = users
      .filter((u) => u.id !== viewerId && applyFilters(u, filters))
      .sort((a, b) => (keywordScore.get(b.id) ?? 0) - (keywordScore.get(a.id) ?? 0))
      .slice(0, AI_POOL_SIZE);

    const cacheKey = createHash("sha256")
      .update(JSON.stringify([plan, language, effectiveQuery, pool.map((u) => [u.id, u.updatedAt])]))
      .digest("hex");
    let matches = rankingCache.get(cacheKey) ?? null;

    if (!matches) {
      if (await consumeAiUsage(viewerId, "search", plan)) {
        try {
          matches = await rankCandidates(effectiveQuery, pool, { plan, language });
          if (matches) rankingCache.set(cacheKey, matches);
          else await refundAiUsage(viewerId, "search");
        } catch (err) {
          console.error("AI match error, using keyword ranking:", err);
          await refundAiUsage(viewerId, "search");
        }
      } else {
        aiLimitReached = true;
      }
    }

    if (matches) {
      const byId = new Map(pool.map((u) => [u.id, u]));
      scoredUsers = matches
        .filter((m) => m.score >= MIN_SCORE && byId.has(m.id))
        .map((m) => ({ user: byId.get(m.id)!, score: m.score, matchReason: m.reason, details: m.details }));
      ranking = "ai";
    }
  }

  // Never suggest the viewer to themselves
  scoredUsers = scoredUsers.filter((su) => su.user.id !== viewerId);
  scoredUsers.sort((a, b) => b.score - a.score);

  const stages = await shortlistStagesFor(
    viewerId,
    scoredUsers.map((su) => su.user.id),
  );

  const results: SearchResult[] = scoredUsers.map((su) => ({
    userId: su.user.id,
    score: Math.round(su.score),
    matchReason: su.matchReason,
    ...(su.details && { details: su.details }),
    user: viewerId ? { ...su.user, shortlist: stages.has(su.user.id) ? { stage: stages.get(su.user.id)! } : null } : su.user,
  }));

  return c.json<ApiResponse<SearchResponse>>({
    success: true,
    data: {
      results,
      query: effectiveQuery,
      totalUsers: users.length,
      searchTimeMs: Date.now() - startTime,
      ranking,
      ...(aiLimitReached && { aiLimitReached }),
    },
  });
});
