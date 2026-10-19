import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuthStore } from "@/stores/authStore";
import { useVacancyApply } from "@/hooks/useVacancyApply";
import styles from "./VacancyActions.module.scss";

interface VacancyActionsProps {
  vacancyId: string;
  vacancyUserId: string;
  applicationCount: number;
}

export function VacancyActions({ vacancyId, vacancyUserId, applicationCount }: VacancyActionsProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const authUser = useAuthStore((s) => s.user);
  const isOwn = authUser?.id === vacancyUserId;
  const { applied, loading, toggle } = useVacancyApply(vacancyId);

  if (isOwn) {
    return (
      <div className={styles.actions}>
        <button
          className={styles.btn}
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/?tab=people&vacancy=${vacancyId}`);
          }}
        >
          {t("jobs.applicants")}
          {applicationCount > 0 ? ` (${applicationCount})` : ""}
        </button>
        <button
          className={styles.btn}
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/?tab=ai&vacancy=${vacancyId}`);
          }}
        >
          {t("jobs.aiMatch")}
        </button>
      </div>
    );
  }

  return (
    <div className={styles.actions}>
      <button
        className={`${styles.btn} ${applied ? styles.btnApplied : styles.btnApply}`}
        onClick={(e) => {
          e.stopPropagation();
          toggle();
        }}
        disabled={loading}
      >
        {applied ? t("jobs.applied") : t("jobs.apply")}
      </button>
    </div>
  );
}
