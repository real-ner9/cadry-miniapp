import type { UserSummary } from "./user.js";

export type ShortlistStage = "new" | "contacted" | "interview" | "offer" | "rejected";

export const SHORTLIST_STAGES: readonly ShortlistStage[] = [
  "new",
  "contacted",
  "interview",
  "offer",
  "rejected",
] as const;

export interface ShortlistEntry {
  candidateId: string;
  stage: ShortlistStage;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  user: UserSummary;
}

export interface ShortlistUpsertPayload {
  stage?: ShortlistStage;
  note?: string | null;
}
