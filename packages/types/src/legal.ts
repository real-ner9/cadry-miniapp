/**
 * Version of the terms + privacy policy. Bump it when either document changes
 * materially: every user is asked to accept the new version on next open.
 */
export const LEGAL_VERSION = "2026-10-27";

export const REPORT_REASONS = ["video", "fake", "spam", "offensive", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export type ReportTarget = "user" | "vacancy";

export interface ReportPayload {
  targetType: ReportTarget;
  targetId: string;
  reason: ReportReason;
  comment?: string;
}
