import { Hono } from "hono";
import type {
  ApiResponse,
  VacancySearchResponse,
  VacancySearchResult,
} from "@cadry/types";
import { db } from "../lib/db.js";
import { getEmbeddingStore } from "../lib/embeddings/index.js";

export const searchVacanciesRoutes = new Hono();

// GET / - Vacancy search
searchVacanciesRoutes.get("/", async (c) => {
  try {
    const query = c.req.query("q");
    const typeFilter = c.req.query("type");
    const locationFilter = c.req.query("location");
    const limit = Math.min(Number(c.req.query("limit")) || 20, 60);
    const offset = Math.max(Number(c.req.query("offset")) || 0, 0);

    let where: any = {};

    // Keyword search on title and description
    if (query && query.trim()) {
      const trimmedQuery = query.trim();
      where.OR = [
        {
          title: {
            contains: trimmedQuery,
            mode: "insensitive" as const,
          },
        },
        {
          description: {
            contains: trimmedQuery,
            mode: "insensitive" as const,
          },
        },
      ];
    }

    // Type filter (exact match)
    if (typeFilter) {
      where.type = typeFilter;
    }

    // Location filter (contains, case-insensitive)
    if (locationFilter && locationFilter.trim()) {
      where.location = {
        contains: locationFilter.trim(),
        mode: "insensitive" as const,
      };
    }

    // Semantic fallback: augment with semantic IDs
    const store = getEmbeddingStore();
    if (store && query && query.trim()) {
      try {
        const semanticResults = await store.search(query.trim(), {
          sourceTypes: ["vacancy"],
          limit: 30,
          minSimilarity: 0.3,
        });
        const semanticIds = semanticResults.map((r) => r.sourceId);
        if (semanticIds.length > 0) {
          const textConditions = where.OR ?? [];
          where = {
            OR: [
              ...textConditions,
              { id: { in: semanticIds } },
            ].filter((w: any) => Object.keys(w).length > 0),
          };
          if (typeFilter) where.type = typeFilter;
          if (locationFilter && locationFilter.trim()) {
            where.location = {
              contains: locationFilter.trim(),
              mode: "insensitive" as const,
            };
          }
        }
      } catch (err) {
        console.error("Vacancy semantic fallback error:", err);
      }
    }

    // Parallel execution: fetch vacancies and count total
    const [vacancies, total] = await Promise.all([
      db.vacancy.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              name: true,
              tgUsername: true,
              thumbnailUrl: true,
              videoNoteThumbUrl: true,
              title: true,
            },
          },
        },
        orderBy: { createdAt: "desc" as const },
        take: limit,
        skip: offset,
      }),
      db.vacancy.count({ where }),
    ]);

    // Map to VacancySearchResult
    const results: VacancySearchResult[] = vacancies.map((row) => ({
      id: row.id,
      userId: row.userId,
      title: row.title,
      description: row.description,
      type: row.type as VacancySearchResult["type"],
      location: row.location,
      applicationCount: row.applicationCount,
      createdAt: row.createdAt.toISOString(),
      author: row.user,
    }));

    return c.json<ApiResponse<VacancySearchResponse>>({
      success: true,
      data: {
        vacancies: results,
        total,
      },
    });
  } catch (error) {
    console.error("Vacancy search error:", error);
    return c.json<ApiResponse>(
      { success: false, error: "Failed to search vacancies" },
      500
    );
  }
});
