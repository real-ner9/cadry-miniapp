import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SavedSearch } from "@cadry/types";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";

export function useSavedSearches(enabled = true) {
  return useQuery({
    queryKey: queryKeys.savedSearches,
    queryFn: () => apiFetch<{ success: boolean; data: SavedSearch[] }>("/saved-searches").then((r) => r.data),
    enabled,
  });
}

export function useSavedSearchMutations() {
  const qc = useQueryClient();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: queryKeys.savedSearches });
    qc.invalidateQueries({ queryKey: queryKeys.billing });
  };
  const create = useMutation({
    mutationFn: (payload: { query: string; vacancyId: string | null }) =>
      apiFetch<{ success: boolean; data: SavedSearch }>("/saved-searches", {
        method: "POST",
        body: JSON.stringify(payload),
      }).then((r) => r.data),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => apiFetch(`/saved-searches/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
  return { create, remove };
}
