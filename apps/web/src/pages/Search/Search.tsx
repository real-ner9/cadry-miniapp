import { useState, useEffect, useDeferredValue } from "react";
import { SwipeTabs, type SwipeTab } from "@/components/SwipeTabs/SwipeTabs";
import { useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { loadAiSearch } from "@/lib/aiSearchMemory";
import { useTranslation } from "react-i18next";
import { Users, Sparkle } from "@phosphor-icons/react";
import { PageHeader } from "@/components/PageHeader/PageHeader";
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

/** Home screen: AI candidate match + keyword people search, two tabs on top, one field docked at the bottom. */
export function Search() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const mode: Mode = useAISearchStore((s) => s.mode);
  const setMode = useAISearchStore((s) => s.setMode);
  const query = useAISearchStore((s) => s.peopleQuery);
  const setQuery = useAISearchStore((s) => s.setPeopleQuery);
  const qc = useQueryClient();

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
    if (searchParams.get("tab") === "people" && q && !query) setQuery(q);
    // The last AI search comes back with its answer (kept on the device), unless the link asks for another
    const state = useAISearchStore.getState();
    const me = useAuthStore.getState().user?.id;
    const saved = me && state.searchNonce === 0 && !state.query ? loadAiSearch(me) : null;
    const urlVacancy = searchParams.get("vacancy");
    const aiQ = searchParams.get("tab") !== "people" ? q : null;
    if (saved && (!aiQ || aiQ === saved.query) && (!urlVacancy || urlVacancy === saved.vacancyId)) {
      qc.setQueryData([...queryKeys.search.ai(saved.query), saved.vacancyId, 1], saved.data);
      useAISearchStore.setState({ query: saved.query, text: saved.query, vacancyId: saved.vacancyId, submittedVacancyId: saved.vacancyId, searchNonce: 1 });
    } else if (searchParams.get("tab") !== "people" && q && !aiQuery) {
      setAiText(q);
      setAiQuery(q);
    }
    // A link names its tab; without one the tab is where a swipe or the last visit left it
    const urlTab = searchParams.get("tab");
    if (urlTab === "people" || urlTab === "ai") setMode(urlTab);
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

  const canSubmit = !!aiText.trim() || !!vacancyId;
  // The viewer's vacancies as a filter in the field, the same on both tabs
  const vacancyFilter = myVacancies?.length
    ? {
        label: t("search.vacancyTitle"),
        active: selectedVacancy?.title ?? null,
        onOpen: () => setFiltersOpen(true),
        onReset: () => setVacancyId(null),
        resetLabel: t("common.resetFilter"),
      }
    : undefined;

  // Each tab has its own search field, pinned to its bottom: it slides with the tab,
  // so there is never a moment when the field on screen belongs to the other tab
  const tabs: SwipeTab[] = [
    {
      id: "ai",
      label: t("search.tabAi"),
      icon: <Sparkle size={18} />,
      activeIcon: <Sparkle size={18} weight="fill" />,
      content: (
        <div className={styles.tab}>
          <SearchAITab />
          <SearchDock
            value={aiText}
            onChange={setAiText}
            onSubmit={() => submitSearch(aiText.trim())}
            canSubmit={canSubmit}
            placeholder={t(vacancyId ? "search.aiChipPlaceholder" : "search.aiPlaceholder")}
            onClear={() => useAISearchStore.getState().clear()}
            showClear={!!aiText || !!aiQuery}
            clearLabel={t("common.clear")}
            submitLabel={t("search.find")}
            filter={vacancyFilter}
          />
        </div>
      ),
    },
    {
      id: "people",
      label: t("search.tabPeople"),
      icon: <Users size={18} />,
      activeIcon: <Users size={18} weight="fill" />,
      content: (
        <div className={styles.tab}>
          <SearchPeopleTab query={deferredQuery} vacancyId={vacancyId} />
          <SearchDock value={query} onChange={setQuery} placeholder={t("search.peoplePlaceholder")} clearLabel={t("common.clear")} filter={vacancyFilter} />
        </div>
      ),
    },
  ];

  return (
    <div className={styles.search}>
      {/* Both tabs side by side: a sideways drag slides one in place of the other under the bar */}
      <SwipeTabs tabs={tabs} active={mode} onChange={(id) => setMode(id as Mode)}>
        <PageHeader position="sticky" center={<SwipeTabs.Bar />} />
        <SwipeTabs.Panels />
      </SwipeTabs>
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
