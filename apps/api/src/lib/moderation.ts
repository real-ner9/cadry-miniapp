import type { ReportPayload, ReportTarget } from "@cadry/types";
import { db } from "./db.js";

/** Users that may appear in search, lists and public profiles */
export const visibleUser = { onboarded: true, hiddenAt: null } as const;

/** Vacancies that may appear to anyone but their owner */
export const visibleVacancy = { hiddenAt: null, user: { hiddenAt: null } } as const;

/** Distinct open reports that hide a target until a moderator decides */
export const AUTO_HIDE_REPORTS = 3;

export type ReportResult =
  | { ok: true; openReports: number; autoHidden: boolean; created: boolean }
  | { ok: false; error: "not_found" | "self" };

/** Owner of a report target, or null when it doesn't exist */
export async function reportTargetOwner(type: ReportTarget, id: string): Promise<string | null> {
  if (type === "user") {
    const u = await db.user.findUnique({ where: { id }, select: { id: true } });
    return u?.id ?? null;
  }
  const v = await db.vacancy.findUnique({ where: { id }, select: { userId: true } });
  return v?.userId ?? null;
}

/**
 * Stores a report (one per reporter and target) and hides the target once
 * AUTO_HIDE_REPORTS different people have open reports about it.
 */
export async function fileReport(reporterId: string, payload: ReportPayload): Promise<ReportResult> {
  const owner = await reportTargetOwner(payload.targetType, payload.targetId);
  if (!owner) return { ok: false, error: "not_found" };
  if (owner === reporterId) return { ok: false, error: "self" };

  const key = { reporterId, targetType: payload.targetType, targetId: payload.targetId };
  const existing = await db.report.findUnique({ where: { reporterId_targetType_targetId: key } });
  if (!existing || existing.resolvedAt) {
    await db.report.upsert({
      where: { reporterId_targetType_targetId: key },
      create: { ...key, reason: payload.reason, comment: payload.comment || null },
      update: { reason: payload.reason, comment: payload.comment || null, resolvedAt: null, createdAt: new Date() },
    });
  }

  const openReports = await db.report.count({
    where: { targetType: payload.targetType, targetId: payload.targetId, resolvedAt: null },
  });
  let autoHidden = false;
  if (openReports >= AUTO_HIDE_REPORTS) autoHidden = await setHidden(payload.targetType, payload.targetId, true);
  return { ok: true, openReports, autoHidden, created: !existing || !!existing.resolvedAt };
}

/** Hides or restores a target; returns true when its state actually changed */
export async function setHidden(type: ReportTarget, id: string, hidden: boolean): Promise<boolean> {
  const where = { id, hiddenAt: hidden ? null : { not: null } };
  const data = { hiddenAt: hidden ? new Date() : null };
  const res = type === "user" ? await db.user.updateMany({ where, data }) : await db.vacancy.updateMany({ where, data });
  return res.count > 0;
}

/** Moderator's decision: closes the open reports and hides or keeps the target */
export async function resolveReports(type: ReportTarget, id: string, hide: boolean): Promise<{ changed: boolean }> {
  await db.report.updateMany({ where: { targetType: type, targetId: id, resolvedAt: null }, data: { resolvedAt: new Date() } });
  return { changed: await setHidden(type, id, hide) };
}
