import { Navigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import type { ApiResponse, VacancyDetail } from "@cadry/types";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { useAuthStore } from "@/stores/authStore";
import { CreateVacancy } from "./CreateVacancy";

/** The owner's edit form for one vacancy; anyone else lands on the vacancy page */
export function EditVacancy({
  vacancyPath = (id: string) => `/vacancy/${id}`,
}: { vacancyPath?: (id: string) => string } = {}) {
  const { id } = useParams<{ id: string }>();
  const viewerId = useAuthStore((s) => s.user?.id);
  const { data: vacancy, isLoading } = useQuery({
    queryKey: queryKeys.vacancies.byId(id!),
    queryFn: () =>
      apiFetch<ApiResponse<VacancyDetail>>(`/vacancies/${id}`).then(
        (r) => r.data ?? null,
      ),
    enabled: !!id,
  });

  if (isLoading) return null;
  if (!vacancy || vacancy.userId !== viewerId)
    return <Navigate to={vacancyPath(id!)} replace />;
  return (
    <CreateVacancy
      key={vacancy.id}
      vacancy={vacancy}
      vacancyPath={vacancyPath}
    />
  );
}
