import { useMutation } from "@tanstack/react-query";
import type { UpdateVacancyPayload, Vacancy } from "@cadry/types";
import { queryClient } from "@/lib/queryClient";
import { queryKeys } from "@/lib/queryKeys";
import { apiFetch } from "@/lib/api";

/** Owner edits a vacancy; every list and the vacancy itself refetch afterwards */
export function useUpdateVacancy() {
  return useMutation({
    mutationFn: ({ id, ...payload }: UpdateVacancyPayload & { id: string }) =>
      apiFetch<{ success: boolean; data: Vacancy }>(`/vacancies/${id}`, {
        method: "PATCH",
        body: JSON.stringify(payload),
      }).then((r) => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.vacancies.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.search.all });
    },
  });
}
