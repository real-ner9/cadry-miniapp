import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import type { SearchResponse, SearchResult } from "@cadry/types";

export type SearchResultWithUser = SearchResult;

interface UseSearchOptions {
  vacancyId?: string | null;
  nonce?: number;
}

export function useSearch(query: string, options?: UseSearchOptions) {
  const vacancyId = options?.vacancyId ?? null;
  const nonce = options?.nonce ?? 0;
  const shouldSearch = nonce > 0;
  const qc = useQueryClient();

  const { data, isLoading: loading, error } = useQuery({
    queryKey: [...queryKeys.search.ai(query), vacancyId, nonce],
    queryFn: async () => {
      const body: Record<string, unknown> = { query };
      if (vacancyId) body.vacancyId = vacancyId;
      const response = await apiFetch<{ success: boolean; data: SearchResponse }>("/search", {
        method: "POST",
        body: JSON.stringify(body),
      });
      // An AI search spends today's quota; keep the plans page counter honest
      if (response.data.ranking === "ai") void qc.invalidateQueries({ queryKey: queryKeys.billing });
      return response.data;
    },
    enabled: shouldSearch,
    staleTime: 60 * 1000,
  });

  return {
    results: data?.results ?? ([] as SearchResultWithUser[]),
    ranking: data?.ranking ?? null,
    aiLimitReached: !!data?.aiLimitReached,
    loading: shouldSearch && loading,
    error: error ? (error instanceof Error ? error.message : "Unknown error") : null,
  };
}
