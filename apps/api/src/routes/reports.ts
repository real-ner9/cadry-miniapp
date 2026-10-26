import { Hono } from "hono";
import { REPORT_REASONS, type ApiResponse, type ReportPayload, type ReportReason } from "@cadry/types";
import { authMiddleware } from "../middleware/auth.js";
import { rateLimit } from "../lib/rateLimit.js";
import { fileReport } from "../lib/moderation.js";
import { notifyModerators } from "../bot/bot.js";

type AuthEnv = { Variables: { userId: string } };

export const reportRoutes = new Hono<AuthEnv>();
reportRoutes.use("*", authMiddleware, rateLimit({ windowMs: 60 * 60_000, maxRequests: 20 }));

// POST /api/reports { targetType, targetId, reason, comment? } — complain about a profile or vacancy
reportRoutes.post("/", async (c) => {
  const body = await c.req.json<Partial<ReportPayload>>().catch(() => null);
  if (
    !body ||
    (body.targetType !== "user" && body.targetType !== "vacancy") ||
    typeof body.targetId !== "string" ||
    !REPORT_REASONS.includes(body.reason as ReportReason)
  ) {
    return c.json<ApiResponse>({ success: false, error: "Invalid report" }, 400);
  }
  const payload: ReportPayload = {
    targetType: body.targetType,
    targetId: body.targetId,
    reason: body.reason as ReportReason,
    comment: typeof body.comment === "string" ? body.comment.trim().slice(0, 500) : undefined,
  };

  const result = await fileReport(c.get("userId"), payload);
  if (!result.ok) {
    return result.error === "self"
      ? c.json<ApiResponse>({ success: false, error: "You can't report yourself" }, 400)
      : c.json<ApiResponse>({ success: false, error: "Not found" }, 404);
  }

  // A repeated report from the same person updates it without pinging moderators again
  if (result.created) {
    void notifyModerators({
      ...payload,
      comment: payload.comment || null,
      openReports: result.openReports,
      autoHidden: result.autoHidden,
    }).catch((err) => console.error("[reports] moderator notification failed:", err));
  }
  return c.json<ApiResponse<null>>({ success: true, data: null });
});
