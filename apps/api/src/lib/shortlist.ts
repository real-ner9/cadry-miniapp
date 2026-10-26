import type { ShortlistStage } from "@cadry/types";
import { db } from "./db.js";

// @cadry/types ships raw .ts, which the compiled API can't load at runtime, so only types
// come from it. The Record keeps this list in step with ShortlistStage at compile time.
const STAGES: Record<ShortlistStage, true> = {
  new: true,
  contacted: true,
  interview: true,
  offer: true,
  rejected: true,
};

export function isShortlistStage(value: unknown): value is ShortlistStage {
  return typeof value === "string" && Object.hasOwn(STAGES, value);
}

/** Map candidateId → stage for everything `ownerId` has shortlisted among `candidateIds`. */
export async function shortlistStagesFor(
  ownerId: string | null,
  candidateIds: string[],
): Promise<Map<string, ShortlistStage>> {
  const map = new Map<string, ShortlistStage>();
  if (!ownerId || candidateIds.length === 0) return map;
  const rows = await db.shortlist.findMany({
    where: { ownerId, candidateId: { in: candidateIds } },
    select: { candidateId: true, stage: true },
  });
  for (const r of rows) map.set(r.candidateId, r.stage as ShortlistStage);
  return map;
}
