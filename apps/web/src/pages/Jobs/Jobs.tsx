import { useState, useEffect, useRef, useCallback, useLayoutEffect, useDeferredValue } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { MagnifyingGlass, Plus } from "@phosphor-icons/react";
import { PageHeader } from "@/components/PageHeader/PageHeader";
import { SearchDock } from "@/components/SearchDock/SearchDock";
import { VacancyCard } from "@/components/VacancyCard/VacancyCard";
import { useJobsSearch } from "@/stores/jobsSearchStore";
import { NO_FILTERS, useVacancySearch, type VacancyFilters } from "@/hooks/useVacancySearch";
import { money } from "@/lib/salary";
import { JobsFilterSheet } from "./JobsFilterSheet";
import { useApiQuery } from "@/hooks/useApiQuery";
import { queryKeys } from "@/lib/queryKeys";
import type { VacancySearchResult } from "@cadry/types";
import { AiThinking } from "@/components/AiThinking/AiThinking";
import { VacancyListSkeleton } from "@/components/VacancyCard/VacancyCardSkeleton";
import styles from "./Jobs.module.scss";


export function Jobs() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const query = useJobsSearch((s) => s.query);
  const setQuery = useJobsSearch((s) => s.setQuery);
  const deferredQuery = useDeferredValue(query);
  const { filters, setFilters, filterCount, results, loading, hasMore, loadMore } = useVacancySearch(deferredQuery);
  const filtered = filterCount > 0;
  // With no search or filter, the vacancies that name the viewer's skills go first; the rest follow as they were
  const { data: matching, isLoading: matchingLoading } = useApiQuery<{ vacancies: VacancySearchResult[] }>(queryKeys.search.matchingVacancies, "/vacancies/matching");
  const fitting = !query.trim() && !filtered ? (matching?.vacancies ?? []) : [];
  const fittingIds = new Set(fitting.map((v) => v.id));
  const list = [...fitting, ...results.filter((v) => !fittingIds.has(v.id))];
  // The order is not known until the fitting ones arrive; wait instead of reshuffling the list under the finger
  const ordering = matchingLoading && !query.trim() && !filtered;
  // A short wait shows the cards' outlines; a long one (the model is reading vacancies) says what is going on
  const [slowOrdering, setSlowOrdering] = useState(false);
  useEffect(() => {
    if (!ordering) return setSlowOrdering(false);
    const timer = setTimeout(() => setSlowOrdering(true), 700);
    return () => clearTimeout(timer);
  }, [ordering]);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState(0);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const closeFilters = useCallback(() => setFiltersOpen(false), []);
  // The chosen filters in a few words, for the tag in the search field
  const filterLabel = (f: VacancyFilters) =>
    [
      f.salaryMin > 0 ? t("jobs.salaryFromValue", { value: money(f.salaryMin, f.salaryCurrency) }) : f.withSalary ? t("jobs.filter.withSalaryShort") : "",
      ...f.formats.map((v) => t(`jobs.format.${v}`)),
      ...f.grades.map((v) => t(`jobs.grade.${v}`)),
      ...f.types.map((v) => t(`jobs.${v}`)),
      f.location,
    ]
      .filter(Boolean)
      .join(" · ");

  useLayoutEffect(() => {
    const header = headerRef.current?.querySelector("header") as HTMLElement | null;
    if (!header) return;
    const update = () => setHeaderHeight(header.offsetHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(header);
    return () => ro.disconnect();
  }, []);

  const observerCallback = useCallback(
    (entries: IntersectionObserverEntry[]) => {
      if (entries[0].isIntersecting && hasMore && !loading) loadMore();
    },
    [hasMore, loading, loadMore],
  );

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(observerCallback, { rootMargin: "200px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [observerCallback]);

  return (
    <div className={styles.page} style={{ "--header-h": `${headerHeight}px` } as React.CSSProperties}>
      <div ref={headerRef}>
        <PageHeader
          position="fixed"
          autoHide
          title={t("jobs.title")}
          left={<span />}
          right={
            <PageHeader.IconButton onClick={() => navigate("/vacancy/new")} aria-label={t("profile.postVacancy")}>
              <Plus size={22} weight="bold" />
            </PageHeader.IconButton>
          }
        />
      </div>

      {ordering && slowOrdering ? (
        // Picking what suits the profile takes the model a few seconds the first time
        <div className={styles.thinking}>
          <AiThinking fill title={t("jobs.matching")} steps={[t("jobs.matchStep1"), t("jobs.matchStep2"), t("jobs.matchStep3")]} hint={t("jobs.matchHint")} />
        </div>
      ) : ordering || (loading && list.length === 0) ? (
        <div className={styles.list}>
          <VacancyListSkeleton count={4} author />
        </div>
      ) : list.length > 0 ? (
        <div className={styles.list}>
          {list.map((v) => (
            <VacancyCard key={v.id} vacancy={v} author={v.author} onClick={() => navigate(`/vacancy/${v.id}`)} />
          ))}
        </div>
      ) : (
        !loading && (
          <div className={styles.empty}>
            <MagnifyingGlass size={48} />
            <p>{t("jobs.noVacancies")}</p>
            {filtered && (
              <button type="button" className={styles.resetFilters} onClick={() => setFilters(NO_FILTERS)}>
                {t("jobs.filter.reset")}
              </button>
            )}
          </div>
        )
      )}

      <div ref={sentinelRef} className={styles.sentinel} />

      {loading && results.length > 0 && (
        <div className={styles.loadingMore}>
          <span className={styles.spinner} />
        </div>
      )}

      <SearchDock
        value={query}
        onChange={setQuery}
        placeholder={t("jobs.placeholder1")}
        clearLabel={t("common.clear")}
        filter={{
          label: t("common.filters"),
          active: filtered ? filterLabel(filters) : null,
          onOpen: () => setFiltersOpen(true),
          onReset: () => setFilters(NO_FILTERS),
          resetLabel: t("common.resetFilter"),
        }}
      />
      <JobsFilterSheet open={filtersOpen} value={filters} onApply={setFilters} onClose={closeFilters} />
    </div>
  );
}
