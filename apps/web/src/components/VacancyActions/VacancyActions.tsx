import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuthStore } from "@/stores/authStore";
import type { ApiResponse } from "@cadry/types";
import { useVacancyApply } from "@/hooks/useVacancyApply";
import { apiFetch } from "@/lib/api";
import { goToBotChat } from "@/telegram/init";
import styles from "./VacancyActions.module.scss";

interface VacancyActionsProps {
  vacancyId: string;
  vacancyUserId: string;
  applicationCount: number;
  /** Questions answered with video notes in the bot before the application is sent */
  questionCount?: number;
  /** Owner's "edit" button: on the vacancy page, not on every card in a list */
  showEdit?: boolean;
}

/** Back to the bot chat: it resends the question the candidate stopped at */
async function continueInBot(vacancyId: string) {
  const res = await apiFetch<ApiResponse<{ botUrl: string | null }>>(
    `/vacancies/${vacancyId}/interview/remind`,
    {
      method: "POST",
    },
  );
  if (res.data?.botUrl) goToBotChat(res.data.botUrl);
}

export function VacancyActions({
  vacancyId,
  vacancyUserId,
  applicationCount,
  questionCount = 0,
  showEdit = false,
}: VacancyActionsProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const authUser = useAuthStore((s) => s.user);
  const isOwn = authUser?.id === vacancyUserId;
  const { status, loading, toggle } = useVacancyApply(vacancyId);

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
        {showEdit && (
          <button
            className={styles.btn}
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/vacancy/${vacancyId}/edit`);
            }}
          >
            {t("jobs.edit")}
          </button>
        )}
      </div>
    );
  }

  if (status === "interview") {
    return (
      <div className={styles.actions}>
        <button
          className={`${styles.btn} ${styles.btnApply}`}
          onClick={(e) => {
            e.stopPropagation();
            void continueInBot(vacancyId);
          }}
        >
          {t("interview.continue")}
        </button>
        <button
          className={styles.btn}
          onClick={(e) => {
            e.stopPropagation();
            toggle();
          }}
          disabled={loading}
        >
          {t("interview.cancel")}
        </button>
      </div>
    );
  }

  const applied = status === "submitted";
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
        {applied
          ? t("jobs.applied")
          : questionCount > 0
            ? t("interview.apply")
            : t("jobs.apply")}
      </button>
    </div>
  );
}
