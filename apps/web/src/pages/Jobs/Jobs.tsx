import { useState, useEffect, useRef, useCallback, useLayoutEffect, useDeferredValue } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { MagnifyingGlass, Plus, Sparkle } from "@phosphor-icons/react";
import { PageHeader } from "@/components/PageHeader/PageHeader";
import { SearchDock } from "@/components/SearchDock/SearchDock";
import { VacancyCard } from "@/components/VacancyCard/VacancyCard";
import { FilterChips, type FilterChipItem } from "@/components/FilterChips/FilterChips";
import { useVacancySearch } from "@/hooks/useVacancySearch";
import { useApiQuery } from "@/hooks/useApiQuery";
import { queryKeys } from "@/lib/queryKeys";
import type { VacancyMatch } from "@cadry/types";
import styles from "./Jobs.module.scss";

const TYPE_IDS = ["fulltime", "parttime", "contract", "freelance"] as const;

export function Jobs() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const { typeFilter, setTypeFilter, results, loading, hasMore, loadMore } = useVacancySearch(deferredQuery);
  // Vacancies that name the viewer's skills; only on the untouched list, a search or filter is its own question
  const { data: matching } = useApiQuery<{ vacancies: VacancyMatch[] }>(queryKeys.search.matchingVacancies, "/vacancies/matching");
  const forYou = !query.trim() && !typeFilter ? (matching?.vacancies ?? []) : [];
  const forYouIds = new Set(forYou.map((v) => v.id));
  const rest = results.filter((v) => !forYouIds.has(v.id));
  const sentinelRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState(0);

  const typeFilters: FilterChipItem[] = [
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

      {forYou.length > 0 && (
        <section data-testid="jobs-for-you">
          <div className={styles.sectionHead}>
            <Sparkle size={16} weight="fill" className={styles.sectionIcon} />
            <h2 className={styles.sectionTitle}>{t("jobs.forYou")}</h2>
            <span className={styles.sectionHint}>{t("jobs.forYouHint")}</span>
          </div>
          <div className={styles.list}>
            {forYou.map((v) => (
              <VacancyCard key={v.id} vacancy={v} author={v.author} matched={v.matched} onClick={() => navigate(`/vacancy/${v.id}`)} />
            ))}
          </div>
          {rest.length > 0 && (
            <div className={styles.sectionHead}>
              <h2 className={styles.sectionTitle}>{t("jobs.all")}</h2>
            </div>
          )}
        </section>
      )}

      {loading && results.length === 0 ? (
        <div className={styles.list}>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className={styles.skeleton} />
          ))}
        </div>
      ) : rest.length > 0 ? (
        <div className={styles.list}>
          {rest.map((v) => (
            <VacancyCard key={v.id} vacancy={v} author={v.author} onClick={() => navigate(`/vacancy/${v.id}`)} />
          ))}
        </div>
      ) : (
        !loading &&
        forYou.length === 0 && (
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
        above={<FilterChips items={typeFilters} activeId={typeFilter} onSelect={setTypeFilter} />}
      />
    </div>
  );
}
