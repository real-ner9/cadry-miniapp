import type { ShortlistStage } from "@cadry/types";
import { SHORTLIST_STAGES } from "@cadry/types";
import { db } from "./db.js";

export function isShortlistStage(value: unknown): value is ShortlistStage {
  return typeof value === "string" && (SHORTLIST_STAGES as readonly string[]).includes(value);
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
