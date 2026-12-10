import { useCallback } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { useJobsSearch } from "@/stores/jobsSearchStore";
import type { VacancyFormat, VacancyGrade, VacancySearchResult, VacancySearchResponse, VacancyType } from "@cadry/types";

const PAGE_SIZE = 20;

/** What the jobs filter sheet sets; all of it is plain filtering on the server, no AI */
export interface VacancyFilters {
  types: VacancyType[];
  formats: VacancyFormat[];
  grades: VacancyGrade[];
  /** 0 = any pay */
  salaryMin: number;
  salaryCurrency: "RUB" | "USD";
  /** Hide vacancies that state no pay */
  withSalary: boolean;
  location: string;
}

export const NO_FILTERS: VacancyFilters = {
  types: [],
  formats: [],
  grades: [],
  salaryMin: 0,
  salaryCurrency: "RUB",
  withSalary: false,
  location: "",
};

export const countFilters = (f: VacancyFilters) =>
  f.types.length + f.formats.length + f.grades.length + (f.salaryMin > 0 ? 1 : 0) + (f.withSalary ? 1 : 0) + (f.location.trim() ? 1 : 0);

function filterParams(f: VacancyFilters): Record<string, string> {
  const p: Record<string, string> = {};
  if (f.types.length) p.type = f.types.join(",");
  if (f.formats.length) p.format = f.formats.join(",");
  if (f.grades.length) p.grade = f.grades.join(",");
  if (f.salaryMin > 0) {
    p.salaryMin = String(f.salaryMin);
    p.salaryCurrency = f.salaryCurrency;
  }
  if (f.withSalary) p.withSalary = "1";
  if (f.location.trim()) p.location = f.location.trim();
  return p;
}

export function useVacancySearch(query: string) {
  const filters = useJobsSearch((s) => s.filters);
  const setFilters = useJobsSearch((s) => s.setFilters);
  const debouncedQuery = useDebouncedValue(query, 300);
  const params = filterParams(filters);

  const {
    data,
    isLoading: loading,
    error,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: queryKeys.search.vacancies(debouncedQuery, new URLSearchParams(params).toString() || null),
    queryFn: async ({ pageParam = 0 }) => {
      const search = new URLSearchParams({ ...params, limit: String(PAGE_SIZE), offset: String(pageParam) });
      if (debouncedQuery.trim()) search.set("q", debouncedQuery.trim());
      const res = await apiFetch<{ success: boolean; data: VacancySearchResponse }>(`/search/vacancies?${search}`);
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
    filters,
    setFilters,
    filterCount: countFilters(filters),
    results,
    loading: loading || isFetchingNextPage,
    error: error ? (error instanceof Error ? error.message : "Unknown error") : null,
    hasMore,
    loadMore,
  };
}
