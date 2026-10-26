import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "@phosphor-icons/react";
import type { VacancyDetail } from "@cadry/types";
import { Avatar } from "@/components/Avatar/Avatar";
import { StageChip } from "@/components/StageChip/StageChip";
import { UpgradeCard } from "@/components/UpgradeCard/UpgradeCard";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useApplicants } from "@/hooks/useApplicants";
import { usePlan } from "@/hooks/useBilling";
import { queryKeys } from "@/lib/queryKeys";
import { CandidatePanel } from "./CandidatePanel";
import styles from "./Hr.module.scss";

/** One vacancy's applicants, best first, with the selected one open on the right */
export function HrVacancy() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const { has } = usePlan();
  const { data: vacancy } = useApiQuery<VacancyDetail>(
    queryKeys.vacancies.byId(id!),
    `/vacancies/${id}`,
  );
  const { data: applicants, isLoading } = useApplicants(id ?? null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = applicants?.find((a) => a.userId === selectedId) ?? null;

  return (
    <div className={styles.page}>
      <header className={styles.pageHead}>
        <div className={styles.titleBlock}>
          <Link to="/hr" className={styles.back}>
            <ArrowLeft size={16} /> {t("hr.nav.vacancies")}
          </Link>
          <h1>{vacancy?.title ?? ""}</h1>
          {vacancy && vacancy.questions.length > 0 && (
            <p className={styles.muted}>
              {t("interview.vacancyQuestions")}: {vacancy.questions.join(" · ")}
            </p>
          )}
        </div>
      </header>

      {!has("applicantScoring") && (
        <div className={styles.upsell}>
          <UpgradeCard plan="pro" text={t("plans.feature.applicantScoring")} />
        </div>
      )}

      <div className={`${styles.split} ${selected ? styles.splitOpen : ""}`}>
        <section className={styles.listPane} aria-label={t("jobs.applicants")}>
          {isLoading ? null : !applicants || applicants.length === 0 ? (
            <div className={styles.empty}>
              <p>{t("search.noApplicants")}</p>
            </div>
          ) : (
            <ul className={styles.rows}>
              {applicants.map((a) => {
                const name =
                  a.user.name || a.user.tgUsername || t("common.unknown");
                return (
                  <li key={a.userId}>
                    <button
                      type="button"
                      className={`${styles.row} ${a.userId === selectedId ? styles.rowActive : ""}`}
                      onClick={() => setSelectedId(a.userId)}
                      aria-pressed={a.userId === selectedId}
                    >
                      <Avatar
                        src={a.user.thumbnailUrl ?? a.user.videoNoteThumbUrl}
                        name={name}
                        size="sm"
                      />
                      <span className={styles.rowMain}>
                        <span className={styles.rowName}>{name}</span>
                        <span className={styles.rowSub}>
                          {a.aiScored ? a.matchReason : a.user.title}
                        </span>
                      </span>
                      <span className={styles.rowSide}>
                        {a.score > 0 && (
                          <span className={styles.score}>{a.score}%</span>
                        )}
                        {a.answers.length > 0 && (
                          <span className={styles.badge}>
                            {t("interview.answersBadge", {
                              count: a.answers.length,
                            })}
                          </span>
                        )}
                        {a.user.shortlist && (
                          <StageChip stage={a.user.shortlist.stage} />
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {selected && (
          <CandidatePanel
            key={selected.userId}
            userId={selected.userId}
            score={selected.score}
            reason={selected.aiScored ? selected.matchReason : undefined}
            answers={selected.answers}
            onClose={() => setSelectedId(null)}
          />
        )}
      </div>
    </div>
  );
}
