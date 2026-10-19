import { useState, useEffect, useRef, useCallback, useLayoutEffect, useDeferredValue } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { MagnifyingGlass, Plus } from "@phosphor-icons/react";
import { PageHeader } from "@/components/PageHeader/PageHeader";
import { SearchBar } from "@/components/SearchBar/SearchBar";
import { VacancyCard } from "@/components/VacancyCard/VacancyCard";
import { FilterChips, type FilterChipItem } from "@/components/FilterChips/FilterChips";
import { useVacancySearch } from "@/hooks/useVacancySearch";
import styles from "./Jobs.module.scss";

const TYPE_IDS = ["fulltime", "parttime", "contract", "freelance"] as const;

export function Jobs() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const { typeFilter, setTypeFilter, results, loading, hasMore, loadMore } = useVacancySearch(deferredQuery);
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
          bottom={<SearchBar value={query} onChange={setQuery} placeholders={[t("jobs.placeholder1"), t("jobs.placeholder2")]} />}
        />
      </div>

      <div className={styles.filters}>
        <FilterChips items={typeFilters} activeId={typeFilter} onSelect={setTypeFilter} />
      </div>

      {loading && results.length === 0 ? (
        <div className={styles.list}>
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className={styles.skeleton} />
          ))}
        </div>
      ) : results.length > 0 ? (
        <div className={styles.list}>
          {results.map((v) => (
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
    </div>
  );
}
