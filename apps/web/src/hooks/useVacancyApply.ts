import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { ApplicationStatus, ApplyResult } from "@cadry/types";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { goToBotChat } from "@/telegram/init";

/**
 * The viewer's application to a vacancy. Applying to a vacancy with questions
 * starts an interview: the bot asks them, so we hand the user over to its chat.
 */
export function useVacancyApply(vacancyId: string) {
  const qc = useQueryClient();
  const key = queryKeys.vacancies.applied(vacancyId);

  const { data } = useQuery({
    queryKey: key,
    queryFn: () =>
      apiFetch<{ success: boolean; data: { applied: boolean; status: ApplicationStatus | null } }>(
        `/vacancies/${vacancyId}/applied`,
      ).then((r) => r.data.status),
  });

  const mutation = useMutation({
    mutationFn: () =>
      apiFetch<{ success: boolean; data: ApplyResult }>(`/vacancies/${vacancyId}/apply`, { method: "POST" }),
    onSuccess: (res) => {
      const status: ApplicationStatus | null = res.data.interview ? "interview" : res.data.applied ? "submitted" : null;
      qc.setQueryData(key, status);
      qc.invalidateQueries({ queryKey: queryKeys.vacancies.all });
      qc.invalidateQueries({ queryKey: queryKeys.search.all });
      if (res.data.interview?.botUrl) goToBotChat(res.data.interview.botUrl);
    },
  });

  return {
    status: data ?? null,
    applied: data === "submitted",
    loading: mutation.isPending,
    toggle: () => mutation.mutate(),
  };
}
