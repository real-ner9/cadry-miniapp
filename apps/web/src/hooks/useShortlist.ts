import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ShortlistEntry, ShortlistStage, ShortlistUpsertPayload } from "@cadry/types";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { useUpgradeRedirect } from "./useUpgradeRedirect";

export function useShortlist() {
  return useQuery({
    queryKey: queryKeys.shortlist.all,
    queryFn: () => apiFetch<{ success: boolean; data: ShortlistEntry[] }>("/shortlist").then((r) => r.data),
  });
}

/** Add/update/remove a candidate; every list that shows a stage badge is refreshed. */
export function useShortlistMutations() {
  const qc = useQueryClient();
  const upgradeOnLimit = useUpgradeRedirect();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: queryKeys.shortlist.all });
    qc.invalidateQueries({ queryKey: queryKeys.search.all });
    qc.invalidateQueries({ queryKey: queryKeys.profile.all });
    qc.invalidateQueries({ queryKey: queryKeys.vacancies.all });
  };

  const upsert = useMutation({
    mutationFn: ({ candidateId, ...payload }: ShortlistUpsertPayload & { candidateId: string }) =>
      apiFetch<{ success: boolean; data: ShortlistEntry }>(`/shortlist/${candidateId}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      }).then((r) => r.data),
    onSuccess: invalidate,
    onError: upgradeOnLimit,
  });

  const remove = useMutation({
    mutationFn: (candidateId: string) => apiFetch(`/shortlist/${candidateId}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });

  return {
    upsert,
    remove,
    /** Toggle: saved → remove, not saved → add as "new" */
    toggle: (candidateId: string, currentStage: ShortlistStage | null | undefined) =>
      currentStage ? remove.mutate(candidateId) : upsert.mutate({ candidateId, stage: "new" }),
    pending: upsert.isPending || remove.isPending,
  };
}
