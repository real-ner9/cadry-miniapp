import { useState, useEffect, useRef, useCallback, useLayoutEffect, useDeferredValue } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { MagnifyingGlass, Plus } from "@phosphor-icons/react";
import { PageHeader } from "@/components/PageHeader/PageHeader";
import { SearchDock } from "@/components/SearchDock/SearchDock";
import { VacancyCard } from "@/components/VacancyCard/VacancyCard";
import { FilterSheet, type FilterOption } from "@/components/FilterSheet/FilterSheet";
import { useVacancySearch } from "@/hooks/useVacancySearch";
import { useApiQuery } from "@/hooks/useApiQuery";
import { queryKeys } from "@/lib/queryKeys";
import type { VacancySearchResult } from "@cadry/types";
import styles from "./Jobs.module.scss";

const TYPE_IDS = ["fulltime", "parttime", "contract", "freelance"] as const;

export function Jobs() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const { typeFilter, setTypeFilter, results, loading, hasMore, loadMore } = useVacancySearch(deferredQuery);
  // With no search or filter, the vacancies that name the viewer's skills go first; the rest follow as they were
  const { data: matching, isLoading: matchingLoading } = useApiQuery<{ vacancies: VacancySearchResult[] }>(queryKeys.search.matchingVacancies, "/vacancies/matching");
  const fitting = !query.trim() && !typeFilter ? (matching?.vacancies ?? []) : [];
  const fittingIds = new Set(fitting.map((v) => v.id));
  const list = [...fitting, ...results.filter((v) => !fittingIds.has(v.id))];
  // The order is not known until the fitting ones arrive; wait instead of reshuffling the list under the finger
  const ordering = matchingLoading && !query.trim() && !typeFilter;
  const sentinelRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState(0);

  const [filtersOpen, setFiltersOpen] = useState(false);
  const typeFilters: FilterOption[] = [
    { id: null, label: t("common.all") },
    ...TYPE_IDS.map((id) => ({ id, label: t(`jobs.${id}`) })),
  ];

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

      {ordering || (loading && list.length === 0) ? (
        <div className={styles.list}>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className={styles.skeleton} />
          ))}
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
          active: typeFilter ? t(`jobs.${typeFilter}`) : null,
          onOpen: () => setFiltersOpen(true),
          onReset: () => setTypeFilter(null),
          resetLabel: t("common.resetFilter"),
        }}
      />
      <FilterSheet
        open={filtersOpen}
        title={t("jobs.typeTitle")}
        options={typeFilters}
        activeId={typeFilter}
        onSelect={setTypeFilter}
        onClose={() => setFiltersOpen(false)}
      />
    </div>
  );
}
