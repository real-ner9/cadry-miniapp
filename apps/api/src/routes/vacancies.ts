import { Hono } from "hono";
import type {
  ApiResponse,
  ApplicationStatus,
  CreateVacancyPayload,
  UpdateVacancyPayload,
  Vacancy,
  VacancyDetail,
  VacancyType,
} from "@cadry/types";
import { MAX_QUESTION_LENGTH, MAX_VACANCY_QUESTIONS } from "@cadry/types";
import { db } from "../lib/db.js";
import { visibleVacancy } from "../lib/moderation.js";
import { authMiddleware } from "../middleware/auth.js";
import { optionalUserId } from "../lib/auth.js";
import { PLAN_LIMITS } from "@cadry/types";
import { getUserPlan, planLimitResponse } from "../lib/plans.js";

type AuthEnv = { Variables: { userId: string } };

export const vacancyRoutes = new Hono<AuthEnv>();

const VACANCY_TYPES = new Set<VacancyType>([
  "fulltime",
  "parttime",
  "contract",
  "freelance",
]);
export const vacancyAuthorSelect = {
  id: true,
  name: true,
  tgUsername: true,
  thumbnailUrl: true,
  videoNoteThumbUrl: true,
  title: true,
} as const;

export function toVacancy(row: any): Vacancy {
  return {
    id: row.id,
    userId: row.userId,
    title: row.title,
    description: row.description,
    type: row.type as VacancyType,
    location: row.location,
    applicationCount: row.applicationCount ?? 0,
    questions: row.questions ?? [],
    createdAt: row.createdAt.toISOString(),
  };
}

/** Up to MAX_VACANCY_QUESTIONS non-empty, trimmed questions */
function cleanQuestions(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return input
    .filter((q): q is string => typeof q === "string")
    .map((q) => q.trim().slice(0, MAX_QUESTION_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_VACANCY_QUESTIONS);
}

// GET /api/vacancies?userId=&limit=&offset=
vacancyRoutes.get("/", async (c) => {
  const userId = c.req.query("userId");
  const limit = Math.min(Number(c.req.query("limit")) || 50, 100);
  const offset = Number(c.req.query("offset")) || 0;

  const viewerId = optionalUserId(c.req.header("Authorization"));
  // Owners still see their own hidden vacancies
  const rows = await db.vacancy.findMany({
    where: {
      ...(userId ? { userId } : {}),
      ...(userId && userId === viewerId ? {} : visibleVacancy),
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    skip: offset,
  });
  return c.json<ApiResponse<Vacancy[]>>({
    success: true,
    data: rows.map(toVacancy),
  });
});

// GET /api/vacancies/:id — single vacancy with author (+ applied flag for viewer)
vacancyRoutes.get("/:id", async (c) => {
  const id = c.req.param("id");
  const viewerId = optionalUserId(c.req.header("Authorization"));

  const row = await db.vacancy.findUnique({
    where: { id },
    include: { user: { select: { ...vacancyAuthorSelect, hiddenAt: true } } },
  });
  if (!row || ((row.hiddenAt || row.user.hiddenAt) && row.userId !== viewerId))
    return c.json<ApiResponse>(
      { success: false, error: "Vacancy not found" },
      404,
    );

  const { hiddenAt: _authorHidden, ...author } = row.user;
  let applied: boolean | undefined;
  let applicationStatus: ApplicationStatus | null | undefined;
  if (viewerId) {
    const application = await db.vacancyApplication.findUnique({
      where: { vacancyId_userId: { vacancyId: id, userId: viewerId } },
      select: { status: true },
    });
    applicationStatus =
      (application?.status as ApplicationStatus | undefined) ?? null;
    applied = applicationStatus === "submitted";
  }

  return c.json<ApiResponse<VacancyDetail>>({
    success: true,
    data: {
      ...toVacancy(row),
      author,
      ...(applied !== undefined && { applied, applicationStatus }),
    },
  });
});

// POST /api/vacancies
vacancyRoutes.post("/", authMiddleware, async (c) => {
  const userId = c.get("userId");
  const body = await c.req.json<CreateVacancyPayload>().catch(() => null);
  const title = body?.title?.trim();
  const description = body?.description?.trim();
  if (!title || !description) {
    return c.json<ApiResponse>(
      { success: false, error: "title and description are required" },
      400,
    );
  }

  const plan = await getUserPlan(userId);
  if (
    (await db.vacancy.count({ where: { userId } })) >=
    PLAN_LIMITS[plan].vacancies
  ) {
    return planLimitResponse(c, "Vacancy limit reached for your plan");
  }

  const row = await db.vacancy.create({
    data: {
      userId,
      title: title.slice(0, 120),
      description: description.slice(0, 5000),
      type: body?.type && VACANCY_TYPES.has(body.type) ? body.type : "fulltime",
      location: (body?.location ?? "").trim().slice(0, 80),
      questions: cleanQuestions(body?.questions),
    },
  });

  return c.json<ApiResponse<Vacancy>>(
    { success: true, data: toVacancy(row) },
    201,
  );
});

// PATCH /api/vacancies/:id — owner only; fields left out stay as they are
vacancyRoutes.patch("/:id", authMiddleware, async (c) => {
  const id = c.req.param("id");
  const row = await db.vacancy.findUnique({
    where: { id },
    select: { userId: true },
  });
  if (!row)
    return c.json<ApiResponse>(
      { success: false, error: "Vacancy not found" },
      404,
    );
  if (row.userId !== c.get("userId"))
    return c.json<ApiResponse>({ success: false, error: "Forbidden" }, 403);

  const body = await c.req.json<UpdateVacancyPayload>().catch(() => null);
  if (!body || typeof body !== "object")
    return c.json<ApiResponse>({ success: false, error: "Invalid body" }, 400);

  const data: {
    title?: string;
    description?: string;
    type?: VacancyType;
    location?: string;
    questions?: string[];
  } = {};
  if (body.title !== undefined) {
    const title = String(body.title).trim();
    if (!title)
      return c.json<ApiResponse>(
        { success: false, error: "title is required" },
        400,
      );
    data.title = title.slice(0, 120);
  }
  if (body.description !== undefined) {
    const description = String(body.description).trim();
    if (!description)
      return c.json<ApiResponse>(
        { success: false, error: "description is required" },
        400,
      );
    data.description = description.slice(0, 5000);
  }
  if (body.type !== undefined) {
    if (!VACANCY_TYPES.has(body.type))
      return c.json<ApiResponse>(
        { success: false, error: "Unknown vacancy type" },
        400,
      );
    data.type = body.type;
  }
  if (body.location !== undefined)
    data.location = String(body.location).trim().slice(0, 80);
  if (body.questions !== undefined)
    data.questions = cleanQuestions(body.questions);

  const updated = await db.vacancy.update({ where: { id }, data });
  return c.json<ApiResponse<Vacancy>>({
    success: true,
    data: toVacancy(updated),
  });
});

// DELETE /api/vacancies/:id — owner only
vacancyRoutes.delete("/:id", authMiddleware, async (c) => {
  const id = c.req.param("id");
  const row = await db.vacancy.findUnique({
    where: { id },
    select: { userId: true },
  });
  if (!row)
    return c.json<ApiResponse>(
      { success: false, error: "Vacancy not found" },
      404,
    );
  if (row.userId !== c.get("userId"))
    return c.json<ApiResponse>({ success: false, error: "Forbidden" }, 403);

  await db.vacancy.delete({ where: { id } });
  return c.json<ApiResponse<null>>({ success: true, data: null });
});
