import { useState, useEffect, useDeferredValue, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { pager, usePager } from "@/lib/pager";
import { ScreenContext, type Screen } from "@/components/TabPager/scope";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Users, Sparkle } from "@phosphor-icons/react";
import { PageHeader } from "@/components/PageHeader/PageHeader";
import { TabBar } from "@/components/TabBar/TabBar";
import { SearchDock } from "@/components/SearchDock/SearchDock";
import { FilterSheet } from "@/components/FilterSheet/FilterSheet";
import { useAuthStore } from "@/stores/authStore";
import { useApiQuery } from "@/hooks/useApiQuery";
import { queryKeys } from "@/lib/queryKeys";
import type { Vacancy } from "@cadry/types";
import { SearchPeopleTab } from "./SearchPeopleTab";
import { SearchAITab } from "./SearchAITab";
import { useAISearchStore } from "@/stores/aiSearchStore";
import styles from "./Search.module.scss";

type Mode = "ai" | "people";

/** One of the home screen's two tabs: a page of its own that scrolls by itself. */
function HomeTab({ name, active, children }: { name: string; active: boolean; children: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const screen = useMemo<Screen>(() => ({ header: name, scroller }), [name]);
  return (
    <div ref={scroller} className={styles.tab} data-active={active ? "" : undefined} data-pane-scroller="" inert={!active} aria-hidden={!active || undefined}>
      <ScreenContext.Provider value={screen}>{children}</ScreenContext.Provider>
    </div>
  );
}

/** Home screen: AI candidate match + keyword people search, two tabs on top, one field docked at the bottom. */
export function Search() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const mode: Mode = useAISearchStore((s) => s.mode);
  const setMode = useAISearchStore((s) => s.setMode);
  const [query, setQuery] = useState(() => (searchParams.get("tab") === "people" ? (searchParams.get("q") ?? "") : ""));

  const aiText = useAISearchStore((s) => s.text);
  const setAiText = useAISearchStore((s) => s.setText);
  const aiQuery = useAISearchStore((s) => s.query);
  const setAiQuery = useAISearchStore((s) => s.setQuery);
  const vacancyId = useAISearchStore((s) => s.vacancyId);
  const setVacancyId = useAISearchStore((s) => s.setVacancyId);
  const submitSearch = useAISearchStore((s) => s.submitSearch);

  // Hydrate from the URL: a refresh, or a link from a vacancy ("AI match", "Applicants")
  useEffect(() => {
    const q = searchParams.get("q");
    if (searchParams.get("tab") !== "people" && q && !aiQuery) {
      setAiText(q);
      setAiQuery(q);
    }
    // A link names its tab; without one the tab is where a swipe or the last visit left it
    const urlTab = searchParams.get("tab");
    if (urlTab === "people" || urlTab === "ai") setMode(urlTab);
    const urlVacancy = searchParams.get("vacancy");
    if (urlVacancy) setVacancyId(urlVacancy);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const deferredQuery = useDeferredValue(query);

  useEffect(() => {
    // Passive effect cleanups run after the next paint, so a tap on a row can
    // navigate away before this timer is cleared; replacing the URL then would
    // throw the user straight back here. Only sync while still on this page.
    // The home screen stays mounted next to the other tab screens: the address is its own only while it is "/"
    const handle = setTimeout(() => {
      if (window.location.pathname !== "/") return;
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          params.set("tab", mode);
          const q = mode === "ai" ? aiQuery : query;
          if (q) params.set("q", q);
          else params.delete("q");
          if (vacancyId) params.set("vacancy", vacancyId);
          else params.delete("vacancy");
          return params;
        },
        { replace: true },
      );
    }, 400);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, query, aiQuery, vacancyId]);

  // The viewer's vacancies scope the search: AI matches against one, people shows its applicants
  const authUser = useAuthStore((s) => s.user);
  const { data: myVacancies } = useApiQuery<Vacancy[]>(queryKeys.vacancies.byUser(authUser?.id ?? ""), `/vacancies?userId=${authUser?.id}`, {
    enabled: !!authUser?.id,
  });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const selectedVacancy = myVacancies?.find((v) => v.id === vacancyId);
  const vacancyOptions = [
    { id: null, label: t("search.anyVacancy") },
    ...(myVacancies ?? []).map((v) => ({ id: v.id, label: v.title, badge: v.applicationCount })),
  ];

  const isAi = mode === "ai";
  // The tab nearest to what is on display, which mid-swipe is ahead of `mode`
  const shownTab = usePager((s) => s.home);
  const stripRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    pager.register("home", stripRef.current);
    pager.register("line", lineRef.current);
    return () => {
      pager.register("home", null);
      pager.register("line", null);
    };
  }, []);
  const canSubmit = !!aiText.trim() || !!vacancyId;

  const tabs = [
    { id: "ai", label: t("search.tabAi"), icon: <Sparkle size={18} />, activeIcon: <Sparkle size={18} weight="fill" /> },
    { id: "people", label: t("search.tabPeople"), icon: <Users size={18} />, activeIcon: <Users size={18} weight="fill" /> },
  ];

  return (
    <div className={styles.search}>
      <PageHeader
        position="sticky"
        center={
          <TabBar
            tabs={tabs}
            activeTab={shownTab === 1 ? "people" : "ai"}
            onTabChange={(id) => pager.go("h", id === "people" ? 1 : 0)}
            layoutId="searchTabs"
            lineRef={lineRef}
          />
        }
      />
      {/* Both tabs side by side: a sideways drag slides one in place of the other under the tab bar (lib/pager) */}
      <div className={styles.viewport}>
        <div ref={stripRef} className={styles.tabs}>
          <HomeTab name="home-ai" active={shownTab === 0}>
            <SearchAITab />
          </HomeTab>
          <HomeTab name="home-people" active={shownTab === 1}>
            <SearchPeopleTab query={deferredQuery} vacancyId={vacancyId} />
          </HomeTab>
        </div>
      </div>
      <SearchDock
        value={isAi ? aiText : query}
        onChange={isAi ? setAiText : setQuery}
        onSubmit={isAi ? () => submitSearch(aiText.trim()) : undefined}
        canSubmit={canSubmit}
        placeholder={isAi ? t(vacancyId ? "search.aiChipPlaceholder" : "search.aiPlaceholder") : t("search.peoplePlaceholder")}
        onClear={isAi ? () => useAISearchStore.getState().clear() : undefined}
        showClear={isAi ? !!aiText || !!aiQuery : undefined}
        clearLabel={t("common.clear")}
        submitLabel={t("search.find")}
        filter={
          myVacancies?.length
            ? {
                label: t("search.vacancyTitle"),
                active: selectedVacancy?.title ?? null,
                onOpen: () => setFiltersOpen(true),
                onReset: () => setVacancyId(null),
                resetLabel: t("common.resetFilter"),
              }
            : undefined
        }
      />
      <FilterSheet
        open={filtersOpen}
        title={t("search.vacancyTitle")}
        options={vacancyOptions}
        activeId={selectedVacancy ? vacancyId : null}
        onSelect={setVacancyId}
        onClose={() => setFiltersOpen(false)}
      />
    </div>
  );
}
