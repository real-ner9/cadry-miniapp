import { useCallback } from "react";
import { useTranslation } from "react-i18next";

/** Coarse, localized "posted N days ago" for vacancy cards. */
export function useVacancyTimeAgo() {
  const { t } = useTranslation();
  return useCallback(
    (dateStr: string) => {
      const diff = Date.now() - new Date(dateStr).getTime();
      const days = Math.floor(diff / 86_400_000);
      if (days > 30) return t("jobs.monthsAgo", { count: Math.floor(days / 30) });
      if (days > 0) return t("jobs.daysAgo", { count: days });
      const hours = Math.floor(diff / 3_600_000);
      if (hours > 0) return t("jobs.hoursAgo", { count: hours });
      return t("jobs.justNow");
    },
    [t],
  );
}
