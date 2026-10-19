import { useMutation } from "@tanstack/react-query";
import type { CreateVacancyPayload, Vacancy } from "@cadry/types";
import { queryClient } from "@/lib/queryClient";
import { queryKeys } from "@/lib/queryKeys";
import { apiFetch } from "@/lib/api";

export function useCreateVacancy() {
  return useMutation({
    mutationFn: (payload: CreateVacancyPayload) =>
      apiFetch<{ success: boolean; data: Vacancy }>("/vacancies", {
        method: "POST",
        body: JSON.stringify(payload),
      }).then((r) => r.data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.vacancies.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.search.all });
    },
  });
}
