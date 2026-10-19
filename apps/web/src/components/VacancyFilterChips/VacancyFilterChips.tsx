import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useAuthStore } from "@/stores/authStore";
import { queryKeys } from "@/lib/queryKeys";
import { FilterChips, type FilterChipItem } from "@/components/FilterChips/FilterChips";
import type { Vacancy } from "@cadry/types";

interface VacancyFilterChipsProps {
  vacancyId: string | null;
  onSelectVacancy: (id: string | null) => void;
}

/** "All | <my vacancy> | <my vacancy>…" — scopes people/AI search to one of the viewer's vacancies. */
export function VacancyFilterChips({ vacancyId, onSelectVacancy }: VacancyFilterChipsProps) {
  const { t } = useTranslation();
  const authUser = useAuthStore((s) => s.user);

  const { data: vacancies } = useApiQuery<Vacancy[]>(
    queryKeys.vacancies.byUser(authUser?.id ?? ""),
    `/vacancies?userId=${authUser?.id}`,
    { enabled: !!authUser?.id },
  );

  const items: FilterChipItem[] = useMemo(() => {
    if (!vacancies || vacancies.length === 0) return [];
    return [
      { id: null, label: t("common.all") },
      ...vacancies.map((v) => ({
        id: v.id,
        label: v.title,
        badge: v.applicationCount > 0 ? v.applicationCount : undefined,
      })),
    ];
  }, [vacancies, t]);

  if (items.length === 0) return null;

  return <FilterChips items={items} activeId={vacancyId} onSelect={onSelectVacancy} />;
}
