import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import type { User } from "@cadry/types";

export interface SearchResultWithUser {
  userId: string;
  score: number;
  matchReason: string;
  user: User;
}

interface SearchApiResponse {
  results: SearchResultWithUser[];
  query: string;
  totalUsers: number;
  searchTimeMs: number;
}

interface UseSearchOptions {
  vacancyId?: string | null;
  nonce?: number;
}

export function useSearch(query: string, options?: UseSearchOptions) {
  const vacancyId = options?.vacancyId ?? null;
  const nonce = options?.nonce ?? 0;
  const shouldSearch = nonce > 0;

  const { data, isLoading: loading, error } = useQuery({
    queryKey: [...queryKeys.search.ai(query), vacancyId, nonce],
    queryFn: async () => {
      const body: Record<string, unknown> = { query };
      if (vacancyId) body.vacancyId = vacancyId;
      const response = await apiFetch<{ success: boolean; data: SearchApiResponse }>("/search", {
        method: "POST",
        body: JSON.stringify(body),
      });
      return response.data.results;
    },
    enabled: shouldSearch,
    staleTime: 60 * 1000,
  });

  return {
    results: data ?? ([] as SearchResultWithUser[]),
    loading: shouldSearch && loading,
    error: error ? (error instanceof Error ? error.message : "Unknown error") : null,
  };
}
