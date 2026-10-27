import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CaretRight, Plus, VideoCamera } from "@phosphor-icons/react";
import { useShortlist } from "@/hooks/useShortlist";
import { useVacancyTimeAgo } from "@/hooks/useVacancyTimeAgo";
import { useMyVacancies } from "./hooks";
import { HrTopbar } from "./parts";
import styles from "./Hr.module.scss";

/** The employer's vacancies as a table, with the hiring totals above it */
export function HrVacancies() {
  const { t } = useTranslation();
  const timeAgo = useVacancyTimeAgo();
  const { data: vacancies, isLoading } = useMyVacancies();
  const { data: shortlist } = useShortlist();

  const stats = [
    { label: t("hr.stats.vacancies"), value: vacancies?.length ?? 0 },
    {
      label: t("hr.stats.applicants"),
      value: vacancies?.reduce((sum, v) => sum + v.applicationCount, 0) ?? 0,
    },
    { label: t("hr.stats.shortlisted"), value: shortlist?.length ?? 0 },
    {
      label: t("hr.stats.interviews"),
      value: shortlist?.filter((e) => e.stage === "interview").length ?? 0,
    },
  ];

  return (
    <div className={styles.page}>
      <HrTopbar
        title={t("hr.nav.vacancies")}
        actions={
          <Link to="/hr/vacancies/new" className={styles.primaryButton}>
            <Plus size={16} weight="bold" /> {t("profile.postVacancy")}
          </Link>
        }
      />

      <div className={styles.scrollBody}>
        <div className={styles.content}>
          <dl className={styles.stats}>
            {stats.map((s) => (
              <div key={s.label} className={styles.stat}>
                <dt>{s.label}</dt>
                <dd>{s.value}</dd>
              </div>
            ))}
          </dl>

          {isLoading ? null : !vacancies || vacancies.length === 0 ? (
            <div className={styles.empty}>
              <p>{t("hr.noVacancies")}</p>
              <p className={styles.muted}>{t("hr.noVacanciesHint")}</p>
            </div>
          ) : (
            <div className={styles.table}>
              <div className={styles.tableHead} aria-hidden>
                <span>{t("hr.table.vacancy")}</span>
                <span>{t("hr.table.applicants")}</span>
                <span>{t("hr.table.questions")}</span>
                <span>{t("hr.table.posted")}</span>
                <span />
              </div>
              <ul>
                {vacancies.map((v) => (
                  <li key={v.id}>
                    <Link
                      to={`/hr/vacancies/${v.id}`}
                      className={styles.tableRow}
                    >
                      <span className={styles.tableTitle}>
                        <strong>{v.title}</strong>
                        <span>
                          {[t(`jobs.${v.type}`), v.location]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      <span className={styles.tableNum}>
                        <strong>{v.applicationCount}</strong>
                        <span className={styles.tableUnit}>
                          {t("hr.applicantsCount", {
                            count: v.applicationCount,
                          })}
                        </span>
                      </span>
                      <span className={styles.tableCell}>
                        {v.questions.length > 0 ? (
                          <span className={styles.tag}>
                            <VideoCamera size={12} weight="fill" />
                            {t("hr.questionsCount", {
                              count: v.questions.length,
                            })}
                          </span>
                        ) : (
                          <span className={styles.muted}>—</span>
                        )}
                      </span>
                      <span className={`${styles.tableCell} ${styles.muted}`}>
                        {timeAgo(v.createdAt)}
                      </span>
                      <CaretRight size={16} className={styles.tableArrow} />
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
