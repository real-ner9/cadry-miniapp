import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PencilSimple } from "@phosphor-icons/react";
import type { ShortlistStage, VacancyDetail } from "@cadry/types";
import { SHORTLIST_STAGES } from "@cadry/types";
import { UpgradeCard } from "@/components/UpgradeCard/UpgradeCard";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useApplicants } from "@/hooks/useApplicants";
import { usePlan } from "@/hooks/useBilling";
import { useVacancyTimeAgo } from "@/hooks/useVacancyTimeAgo";
import { queryKeys } from "@/lib/queryKeys";
import { CandidatePanel } from "./CandidatePanel";
import { useListKeys } from "./hooks";
import { CandidateRow, HrTopbar, PanelPlaceholder } from "./parts";
import styles from "./Hr.module.scss";

type Filter = "all" | "unsorted" | ShortlistStage;
type Sort = "score" | "newest";

/** One vacancy's applicants on the left, the picked one on the right */
export function HrVacancy() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const { has } = usePlan();
  const timeAgo = useVacancyTimeAgo();
  const { data: vacancy } = useApiQuery<VacancyDetail>(
    queryKeys.vacancies.byId(id!),
    `/vacancies/${id}`,
  );
  const { data: applicants, isLoading } = useApplicants(id ?? null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("score");

  const all = useMemo(() => applicants ?? [], [applicants]);
  const count = (f: Filter) =>
    all.filter((a) =>
      f === "all"
        ? true
        : f === "unsorted"
          ? !a.user.shortlist
          : a.user.shortlist?.stage === f,
    ).length;

  const visible = useMemo(() => {
    const list = all.filter((a) =>
      filter === "all"
        ? true
        : filter === "unsorted"
          ? !a.user.shortlist
          : a.user.shortlist?.stage === filter,
    );
    return sort === "score"
      ? [...list].sort((a, b) => b.score - a.score)
      : [...list].sort((a, b) => b.appliedAt.localeCompare(a.appliedAt));
  }, [all, filter, sort]);

  const ids = useMemo(() => visible.map((a) => a.userId), [visible]);
  useListKeys(ids, selectedId, setSelectedId);

  const selected = all.find((a) => a.userId === selectedId) ?? null;
  const filters: Filter[] = ["all", "unsorted", ...SHORTLIST_STAGES];

  return (
    <div className={styles.page}>
      <HrTopbar
        back={{ to: "/hr", label: t("hr.nav.vacancies") }}
        title={vacancy?.title ?? ""}
        subtitle={
          vacancy &&
          [
            t(`jobs.${vacancy.type}`),
            vacancy.location,
            t("hr.applicantsCount", { count: all.length }),
            vacancy.questions.length > 0 &&
              t("hr.questionsCount", { count: vacancy.questions.length }),
          ]
            .filter(Boolean)
            .join(" · ")
        }
        actions={
          <>
            <select
              className={styles.select}
              value={sort}
              onChange={(e) => setSort(e.target.value as Sort)}
              aria-label={t("hr.sort")}
            >
              <option value="score">{t("hr.sortScore")}</option>
              <option value="newest">{t("hr.sortNewest")}</option>
            </select>
            <Link
              to={`/hr/vacancies/${id}/edit`}
              className={styles.ghostButton}
            >
              <PencilSimple size={16} /> {t("jobs.edit")}
            </Link>
          </>
        }
      />

      <div className={`${styles.split} ${selected ? styles.splitOpen : ""}`}>
        <section className={styles.listPane} aria-label={t("jobs.applicants")}>
          <div className={styles.paneHead}>
            <div
              className={styles.filters}
              role="group"
              aria-label={t("hr.filter")}
            >
              {filters
                .filter((f) => f === "all" || f === filter || count(f) > 0)
                .map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`${styles.filter} ${filter === f ? styles.filterOn : ""}`}
                    aria-pressed={filter === f}
                    onClick={() => setFilter(f)}
                  >
                    {f === "all"
                      ? t("hr.filterAll")
                      : f === "unsorted"
                        ? t("hr.filterUnsorted")
                        : t(`shortlist.stages.${f}`)}
                    <span>{count(f)}</span>
                  </button>
                ))}
            </div>
          </div>

          <div className={styles.paneBody}>
            {!has("applicantScoring") && (
              <div className={styles.upsell}>
                <UpgradeCard
                  plan="pro"
                  text={t("plans.feature.applicantScoring")}
                />
              </div>
            )}
            {isLoading ? null : all.length === 0 ? (
              <div className={styles.empty}>
                <p>{t("search.noApplicants")}</p>
                {vacancy && vacancy.questions.length === 0 && (
                  <p className={styles.muted}>{t("hr.noQuestionsHint")}</p>
                )}
              </div>
            ) : visible.length === 0 ? (
              <div className={styles.empty}>
                <p>{t("hr.emptyFilter")}</p>
              </div>
            ) : (
              <ul className={styles.rows}>
                {visible.map((a) => (
                  <CandidateRow
                    key={a.userId}
                    id={a.userId}
                    name={
                      a.user.name || a.user.tgUsername || t("common.unknown")
                    }
                    avatar={a.user.thumbnailUrl ?? a.user.videoNoteThumbUrl}
                    title={a.user.title}
                    reason={a.aiScored ? a.matchReason : null}
                    score={a.aiScored ? a.score : 0}
                    answers={a.answers.length}
                    stage={a.user.shortlist?.stage}
                    meta={timeAgo(a.appliedAt)}
                    selected={a.userId === selectedId}
                    onSelect={setSelectedId}
                  />
                ))}
              </ul>
            )}
          </div>
        </section>

        <div className={styles.detailPane}>
          {selected ? (
            <CandidatePanel
              key={selected.userId}
              userId={selected.userId}
              score={selected.aiScored ? selected.score : undefined}
              reason={selected.aiScored ? selected.matchReason : undefined}
              answers={selected.answers}
              vacancyId={id}
              onClose={() => setSelectedId(null)}
            />
          ) : (
            <PanelPlaceholder />
          )}
        </div>
      </div>
    </div>
  );
}
