import { useState, useCallback } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import type { VacancySearchResult, VacancySearchResponse } from "@cadry/types";

const PAGE_SIZE = 20;

export function useVacancySearch(query: string) {
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const debouncedQuery = useDebouncedValue(query, 300);

  const {
    data,
    isLoading: loading,
    error,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: queryKeys.search.vacancies(debouncedQuery, typeFilter),
    queryFn: async ({ pageParam = 0 }) => {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(pageParam) });
      if (debouncedQuery.trim()) params.set("q", debouncedQuery.trim());
      if (typeFilter) params.set("type", typeFilter);
      const res = await apiFetch<{ success: boolean; data: VacancySearchResponse }>(
        `/search/vacancies?${params}`,
      );
      return res.data.vacancies;
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) => {
      if (lastPage.length < PAGE_SIZE) return undefined;
      return allPages.reduce((acc, page) => acc + page.length, 0);
    },
  });

  const results: VacancySearchResult[] = data?.pages.flat() ?? [];
  const hasMore = hasNextPage ?? false;

  const loadMore = useCallback(() => {
    if (!isFetchingNextPage && hasMore) {
      fetchNextPage();
    }
  }, [isFetchingNextPage, hasMore, fetchNextPage]);

  return {
    typeFilter,
    setTypeFilter,
    results,
    loading: loading || isFetchingNextPage,
    error: error ? (error instanceof Error ? error.message : "Unknown error") : null,
    hasMore,
    loadMore,
  };
}
