import { Hono } from "hono";
import type { ApiResponse, SearchQuery, SearchResponse, SearchResult } from "@cadry/types";
import { db } from "../lib/db.js";
import { applyFilters, searchUsers } from "../lib/searchEngine.js";
import { toUser } from "../lib/mappers.js";
import { optionalUserId } from "../lib/auth.js";
import { shortlistStagesFor } from "../lib/shortlist.js";
import { AI_POOL_SIZE, isAiMatchEnabled, rankCandidates } from "../lib/aiMatch.js";

export const searchRoutes = new Hono();

const MIN_SCORE = 25;

// POST /api/search — AI candidate match (Claude ranking, keyword scoring as fallback)
searchRoutes.post("/", async (c) => {
  try {
    const body = (await c.req.json()) as SearchQuery;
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

    const rows = await db.user.findMany({ where: { onboarded: true } });
    const users = rows.map((r) => toUser(r));

    const keywordScored = searchUsers(users, effectiveQuery, filters);
    let scoredUsers = keywordScored.filter((su) => su.score >= MIN_SCORE);

    if (isAiMatchEnabled() && effectiveQuery.trim()) {
      try {
        // Keyword score decides who reaches Claude when there are more
        // candidates than fit in one request; zero-score users still qualify.
        const keywordScore = new Map(keywordScored.map((su) => [su.user.id, su.score]));
        const pool = users
          .filter((u) => u.id !== viewerId && applyFilters(u, filters))
          .sort((a, b) => (keywordScore.get(b.id) ?? 0) - (keywordScore.get(a.id) ?? 0))
          .slice(0, AI_POOL_SIZE);
        const viewer = viewerId ? await db.user.findUnique({ where: { id: viewerId }, select: { language: true } }) : null;
        const matches = await rankCandidates(effectiveQuery, pool, viewer?.language === "ru" ? "ru" : "en");
        if (matches) {
          const byId = new Map(pool.map((u) => [u.id, u]));
          scoredUsers = matches
            .filter((m) => m.score >= MIN_SCORE)
            .map((m) => ({ user: byId.get(m.id)!, score: m.score, matchReason: m.reason }));
        }
      } catch (err) {
        console.error("AI match error, using keyword ranking:", err);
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
      user: viewerId ? { ...su.user, shortlist: stages.has(su.user.id) ? { stage: stages.get(su.user.id)! } : null } : su.user,
    }));

    return c.json<ApiResponse<SearchResponse>>({
      success: true,
      data: { results, query: effectiveQuery, totalUsers: users.length, searchTimeMs: Date.now() - startTime },
    });
  } catch {
    return c.json<ApiResponse>({ success: false, error: "Invalid search request" }, 400);
  }
});
