import { useCallback } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import type { PeopleSearchResult, PeopleSearchResponse } from "@cadry/types";

const PAGE_SIZE = 30;

export function usePeopleSearch(query: string) {
  const debouncedQuery = useDebouncedValue(query, 300);

  const {
    data,
    isLoading: loading,
    error,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: queryKeys.search.people(debouncedQuery),
    queryFn: async ({ pageParam = 0 }) => {
      const q = debouncedQuery.trim();
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(pageParam) });
      if (q) params.set("q", q);
      const response = await apiFetch<{ success: boolean; data: PeopleSearchResponse }>(
        `/search/people?${params}`,
      );
      return response.data.users;
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage, allPages) => {
      if (lastPage.length < PAGE_SIZE) return undefined;
      return allPages.reduce((acc, page) => acc + page.length, 0);
    },
  });

  const results: PeopleSearchResult[] = data?.pages.flat() ?? [];
  const hasMore = hasNextPage ?? false;

  const loadMore = useCallback(() => {
    if (!isFetchingNextPage && hasMore) {
      fetchNextPage();
    }
  }, [isFetchingNextPage, hasMore, fetchNextPage]);

  return {
    results,
    loading: loading || isFetchingNextPage,
    error: error ? (error instanceof Error ? error.message : "Unknown error") : null,
    hasMore,
    loadMore,
  };
}
