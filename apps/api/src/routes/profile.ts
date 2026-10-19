import { Hono } from "hono";
import type { ApiResponse, User } from "@cadry/types";
import { db } from "../lib/db.js";
import { authMiddleware } from "../middleware/auth.js";
import { toUser } from "../lib/mappers.js";
import { pickProfileFields } from "../lib/profileFields.js";
import { getEmbeddingStore } from "../lib/embeddings/index.js";

type AuthEnv = { Variables: { userId: string } };

export const profileRoutes = new Hono<AuthEnv>();
profileRoutes.use("*", authMiddleware);

// GET /api/me/profile
profileRoutes.get("/", async (c) => {
  const user = await db.user.findUnique({ where: { id: c.get("userId") } });
  if (!user) return c.json<ApiResponse>({ success: false, error: "User not found" }, 404);
  return c.json<ApiResponse<User>>({ success: true, data: toUser(user, { includePrivate: true }) });
});

// PUT /api/me/profile — update editable fields (+ manual language override)
profileRoutes.put("/", async (c) => {
  const userId = c.get("userId");
  const body = await c.req.json().catch(() => ({}));
  const fields = pickProfileFields(body);

  const language = body.language === "ru" || body.language === "en" ? body.language : undefined;

  const updated = await db.user.update({
    where: { id: userId },
    data: { ...fields, ...(language ? { language, languageManual: true } : {}) },
  });

  const store = getEmbeddingStore();
  if (store && updated.onboarded) {
    store.upsert("user", updated.id, updated).catch((err) => console.error("User embedding upsert error:", err));
  }

  return c.json<ApiResponse<User>>({ success: true, data: toUser(updated, { includePrivate: true }) });
});

// PUT /api/me/profile/skills — replace the ordered skills list
profileRoutes.put("/skills", async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const { skills } = pickProfileFields({ skills: body.skills });
  const updated = await db.user.update({
    where: { id: c.get("userId") },
    data: { skills: skills ?? [] },
  });
  return c.json<ApiResponse<{ skills: string[] }>>({ success: true, data: { skills: updated.skills } });
});
