import { Hono } from "hono";
import type { ApiResponse } from "@cadry/types";
import { getEmbeddingStore } from "../lib/embeddings/index.js";
import { db } from "../lib/db.js";
import { toUserSummary, userSummarySelect } from "../lib/mappers.js";

export const semanticSearchRoutes = new Hono();

// POST /api/search/semantic — unified semantic search over users and vacancies
semanticSearchRoutes.post("/", async (c) => {
  try {
    const body = await c.req.json();
    const { query, types, limit = 20, minSimilarity = 0.3 } = body;

    if (!query || typeof query !== "string") {
      return c.json<ApiResponse>({ success: false, error: "query is required" }, 400);
    }

    const store = getEmbeddingStore();
    if (!store) {
      return c.json<ApiResponse>(
        { success: false, error: "Semantic search is not configured (missing OPENAI_API_KEY)" },
        503,
      );
    }

    const results = await store.search(query, {
      sourceTypes: types,
      limit: Math.min(limit, 50),
      minSimilarity,
    });

    const userIds = results.filter((r) => r.sourceType === "user").map((r) => r.sourceId);
    const vacancyIds = results.filter((r) => r.sourceType === "vacancy").map((r) => r.sourceId);

    const [users, vacancies] = await Promise.all([
      userIds.length > 0
        ? db.user.findMany({ where: { id: { in: userIds }, onboarded: true }, select: userSummarySelect })
        : [],
      vacancyIds.length > 0
        ? db.vacancy.findMany({
            where: { id: { in: vacancyIds } },
            include: { user: { select: { id: true, name: true, tgUsername: true, thumbnailUrl: true, videoNoteThumbUrl: true, title: true } } },
          })
        : [],
    ]);

    const userMap = new Map(users.map((u) => [u.id, toUserSummary(u)]));
    const vacancyMap = new Map(vacancies.map((v) => [v.id, v]));

    const enriched = results
      .map((r) => {
        const entity = r.sourceType === "user" ? userMap.get(r.sourceId) : vacancyMap.get(r.sourceId);
        if (!entity) return null;
        return { sourceType: r.sourceType, sourceId: r.sourceId, similarity: r.similarity, entity };
      })
      .filter(Boolean);

    return c.json<ApiResponse>({
      success: true,
      data: { results: enriched, query, total: enriched.length },
    });
  } catch (error) {
    console.error("Semantic search error:", error);
    return c.json<ApiResponse>({ success: false, error: "Semantic search failed" }, 500);
  }
});
