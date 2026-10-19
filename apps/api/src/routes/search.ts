import { Hono } from "hono";
import type { ApiResponse, SearchQuery, SearchResponse, SearchResult } from "@cadry/types";
import { db } from "../lib/db.js";
import { searchUsers } from "../lib/searchEngine.js";
import { toUser } from "../lib/mappers.js";
import { optionalUserId } from "../lib/auth.js";
import { shortlistStagesFor } from "../lib/shortlist.js";
import { getEmbeddingStore } from "../lib/embeddings/index.js";

export const searchRoutes = new Hono();

const MIN_SCORE = 25;

// POST /api/search — AI candidate match (keyword scoring + semantic fallback)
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

    let scoredUsers = searchUsers(users, effectiveQuery, filters).filter((su) => su.score >= MIN_SCORE);

    // Semantic fallback: if keyword search yields few results, try embeddings
    const store = getEmbeddingStore();
    if (store && effectiveQuery && scoredUsers.length < 3) {
      try {
        const semanticResults = await store.search(effectiveQuery, {
          sourceTypes: ["user"],
          limit: 20,
          minSimilarity: 0.3,
        });
        if (semanticResults.length > 0) {
          const existingIds = new Set(scoredUsers.map((su) => su.user.id));
          const simMap = new Map(semanticResults.map((r) => [r.sourceId, r.similarity]));
          const additional = users
            .filter((u) => simMap.has(u.id) && !existingIds.has(u.id))
            .map((u) => ({ user: u, score: (simMap.get(u.id) ?? 0) * 100, matchReason: "Semantic match" }));
          scoredUsers = [...scoredUsers, ...additional];
        }
      } catch (err) {
        console.error("Semantic search fallback error:", err);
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
