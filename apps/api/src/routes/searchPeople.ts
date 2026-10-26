import { Hono } from "hono";
import type { ApiResponse, PeopleSearchResponse } from "@cadry/types";
import { db } from "../lib/db.js";
import { visibleUser } from "../lib/moderation.js";
import { optionalUserId } from "../lib/auth.js";
import { toUserSummary, userSummarySelect } from "../lib/mappers.js";
import { shortlistStagesFor } from "../lib/shortlist.js";

export const searchPeopleRoutes = new Hono();

// GET /api/search/people?q=&limit=&offset= — keyword people search
searchPeopleRoutes.get("/", async (c) => {
  try {
    const query = c.req.query("q")?.trim();
    const limit = Math.min(Number(c.req.query("limit")) || 30, 60);
    const offset = Math.max(Number(c.req.query("offset")) || 0, 0);
    const viewerId = optionalUserId(c.req.header("Authorization"));

    const where: any = { ...visibleUser };
    if (query) {
      where.OR = [
        { tgUsername: { contains: query, mode: "insensitive" } },
        { name: { contains: query, mode: "insensitive" } },
        { title: { contains: query, mode: "insensitive" } },
        { skills: { has: query } },
      ];
    }

    const [users, total] = await Promise.all([
      db.user.findMany({
        where,
        select: userSummarySelect,
        orderBy: [{ verifiedAt: "desc" }, { createdAt: "desc" }],
        take: limit,
        skip: offset,
      }),
      db.user.count({ where }),
    ]);

    const stages = await shortlistStagesFor(
      viewerId,
      users.map((u) => u.id),
    );

    return c.json<ApiResponse<PeopleSearchResponse>>({
      success: true,
      data: {
        users: users.map((u) => toUserSummary(u, viewerId ? (stages.get(u.id) ?? null) : undefined)),
        total,
      },
    });
  } catch (error) {
    console.error("People search error:", error);
    return c.json<ApiResponse>({ success: false, error: "Failed to search people" }, 500);
  }
});
