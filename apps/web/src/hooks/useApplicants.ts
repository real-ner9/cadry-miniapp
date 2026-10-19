import { useQuery } from "@tanstack/react-query";
import type { VacancyApplicant } from "@cadry/types";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";

export function useApplicants(vacancyId: string | null) {
  return useQuery({
    queryKey: queryKeys.vacancies.applicants(vacancyId ?? ""),
    queryFn: async () => {
      const res = await apiFetch<{ success: boolean; data: { applicants: VacancyApplicant[] } }>(
        `/vacancies/${vacancyId}/applicants`,
      );
      return res.data.applicants;
    },
    enabled: !!vacancyId,
  });
}
