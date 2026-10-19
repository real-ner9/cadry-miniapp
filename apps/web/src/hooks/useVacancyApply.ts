import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";

export function useVacancyApply(vacancyId: string) {
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: queryKeys.vacancies.applied(vacancyId),
    queryFn: () =>
      apiFetch<{ success: boolean; data: { applied: boolean } }>(`/vacancies/${vacancyId}/applied`).then(
        (r) => r.data.applied,
      ),
  });

  const mutation = useMutation({
    mutationFn: () =>
      apiFetch<{ success: boolean; data: { applied: boolean; applicationCount: number } }>(
        `/vacancies/${vacancyId}/apply`,
        { method: "POST" },
      ),
    onSuccess: (res) => {
      qc.setQueryData(queryKeys.vacancies.applied(vacancyId), res.data.applied);
      qc.invalidateQueries({ queryKey: queryKeys.vacancies.all });
      qc.invalidateQueries({ queryKey: queryKeys.search.all });
    },
  });

  return {
    applied: data ?? false,
    loading: mutation.isPending,
    toggle: () => mutation.mutate(),
  };
}
