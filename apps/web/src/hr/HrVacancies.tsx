import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Plus, UsersThree, VideoCamera } from "@phosphor-icons/react";
import type { Vacancy } from "@cadry/types";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useVacancyTimeAgo } from "@/hooks/useVacancyTimeAgo";
import { queryKeys } from "@/lib/queryKeys";
import { useAuthStore } from "@/stores/authStore";
import styles from "./Hr.module.scss";

/** The employer's vacancies with how many people applied */
export function HrVacancies() {
  const { t } = useTranslation();
  const userId = useAuthStore((s) => s.user!.id);
  const timeAgo = useVacancyTimeAgo();
  const { data: vacancies, isLoading } = useApiQuery<Vacancy[]>(
    [...queryKeys.vacancies.all, "mine", userId],
    `/vacancies?userId=${userId}`,
  );

  return (
    <div className={styles.page}>
      <header className={styles.pageHead}>
        <h1>{t("hr.nav.vacancies")}</h1>
        <Link to="/hr/vacancies/new" className={styles.primaryLink}>
          <Plus size={16} weight="bold" /> {t("profile.postVacancy")}
        </Link>
      </header>

      {isLoading ? null : !vacancies || vacancies.length === 0 ? (
        <div className={styles.empty}>
          <p>{t("hr.noVacancies")}</p>
          <p className={styles.muted}>{t("hr.noVacanciesHint")}</p>
        </div>
      ) : (
        <ul className={styles.cards}>
          {vacancies.map((v) => (
            <li key={v.id}>
              <Link to={`/hr/vacancies/${v.id}`} className={styles.card}>
                <span className={styles.cardTitle}>{v.title}</span>
                <span className={styles.muted}>
                  {[t(`jobs.${v.type}`), v.location, timeAgo(v.createdAt)]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
                <span className={styles.cardStats}>
                  <span>
                    <UsersThree size={16} />{" "}
                    {t("hr.applicantsCount", { count: v.applicationCount })}
                  </span>
                  {v.questions.length > 0 && (
                    <span>
                      <VideoCamera size={16} />{" "}
                      {t("hr.questionsCount", { count: v.questions.length })}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
