import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useDeferredValue,
} from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Users, Sparkle } from "@phosphor-icons/react";
import { SwipeTabs } from "@/components/SwipeTabs/SwipeTabs";
import { SwipeTabPanel } from "@/components/SwipeTabs/SwipeTabPanel";
import { TabBar } from "@/components/TabBar/TabBar";
import { PageHeader } from "@/components/PageHeader/PageHeader";
import { SearchBar } from "@/components/SearchBar/SearchBar";
import { useAuthStore } from "@/stores/authStore";
import { useApiQuery } from "@/hooks/useApiQuery";
import { queryKeys } from "@/lib/queryKeys";
import type { Vacancy } from "@cadry/types";
import { SearchPeopleTab } from "./SearchPeopleTab";
import { SearchAITab } from "./SearchAITab";
import { useAISearchStore } from "@/stores/aiSearchStore";
import styles from "./Search.module.scss";

/** Home screen: AI candidate match + keyword people search. */
export function Search() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState(
    () => searchParams.get("tab") || "ai",
  );
  const [query, setQuery] = useState(() => searchParams.get("q") ?? "");

  const tabs = [
    {
      id: "ai",
      label: t("search.tabAi"),
      icon: <Sparkle size={22} />,
      activeIcon: <Sparkle size={22} weight="fill" />,
    },
    {
      id: "people",
      label: t("search.tabPeople"),
      icon: <Users size={22} />,
      activeIcon: <Users size={22} weight="fill" />,
    },
  ];

  const aiText = useAISearchStore((s) => s.text);
  const setAiText = useAISearchStore((s) => s.setText);
  const aiQuery = useAISearchStore((s) => s.query);
  const setAiQuery = useAISearchStore((s) => s.setQuery);
  const vacancyId = useAISearchStore((s) => s.vacancyId);
  const setVacancyId = useAISearchStore((s) => s.setVacancyId);
  const submitSearch = useAISearchStore((s) => s.submitSearch);

  // Hydrate store from URL on first visit / page refresh
  useEffect(() => {
    const tab = searchParams.get("tab");
    const q = searchParams.get("q");
    if (tab === "ai" && q && !aiQuery) {
      setAiText(q);
      setAiQuery(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const deferredQuery = useDeferredValue(query);

  // Measure the fixed header so content padding follows the search bar height
  const headerWrapperRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState(0);

  useLayoutEffect(() => {
    const header = headerWrapperRef.current?.querySelector(
      "header",
    ) as HTMLElement | null;
    if (!header) return;
    const update = () => setHeaderHeight(header.offsetHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(header);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    // Passive effect cleanups run after the next paint, so a tap on a row can
    // navigate away before this timer is cleared; replacing the URL then would
    // throw the user straight back here. Only sync while still on this page.
    const path = window.location.pathname;
    const handle = setTimeout(() => {
      if (window.location.pathname !== path) return;
      setSearchParams(
        (prev) => {
          const params = new URLSearchParams(prev);
          params.set("tab", activeTab);
          const q = activeTab === "ai" ? aiQuery : query;
          if (q) params.set("q", q);
          else params.delete("q");
          return params;
        },
        { replace: true },
      );
    }, 400);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, query, aiQuery]);

  const authUser = useAuthStore((s) => s.user);
  const { data: myVacancies } = useApiQuery<Vacancy[]>(
    queryKeys.vacancies.byUser(authUser?.id ?? ""),
    `/vacancies?userId=${authUser?.id}`,
    { enabled: !!authUser?.id },
  );
  const selectedVacancy = myVacancies?.find((v) => v.id === vacancyId);

  const handleAiSubmit = () => {
    if (aiText.trim() || vacancyId) submitSearch(aiText.trim());
  };

  const isAiTab = activeTab === "ai";

  const bottomSlot = (
    <SearchBar
      value={isAiTab ? aiText : query}
      onChange={isAiTab ? setAiText : setQuery}
      onSubmit={isAiTab ? handleAiSubmit : undefined}
      placeholders={
        isAiTab
          ? [t("search.aiPlaceholder")]
          : [t("search.peoplePlaceholder1"), t("search.peoplePlaceholder2")]
      }
      aiMode={isAiTab}
      aiPlaceholder={t("search.aiPlaceholder")}
      aiChipPlaceholder={t("search.aiChipPlaceholder")}
      onClear={isAiTab ? () => useAISearchStore.getState().clear() : undefined}
      showClear={isAiTab ? !!aiText || !!aiQuery : undefined}
      vacancyChip={
        isAiTab && selectedVacancy
          ? {
              id: selectedVacancy.id,
              label: selectedVacancy.title,
              onRemove: () => setVacancyId(null),
            }
          : null
      }
    />
  );

  const headerVar = isAiTab
    ? "0px"
    : headerHeight
      ? `${headerHeight}px`
      : undefined;

  return (
    <div
      className={styles.search}
      style={
        headerVar
          ? ({ "--header-h": headerVar } as React.CSSProperties)
          : undefined
      }
    >
      <SwipeTabs
        tabs={tabs}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        layoutId="searchTabs"
        swipeEnabled={!isAiTab}
        renderTabBar={(props) => (
          <div ref={headerWrapperRef}>
            <PageHeader
              position={isAiTab ? "sticky" : "fixed"}
              autoHide={!isAiTab}
              center={
                <TabBar
                  tabs={props.tabs}
                  activeTab={props.activeTab}
                  onTabChange={props.onTabChange}
                  layoutId="searchTabs"
                />
              }
              bottom={bottomSlot}
            />
          </div>
        )}
      >
        <SwipeTabPanel id="ai">
          <SearchAITab />
        </SwipeTabPanel>
        <SwipeTabPanel id="people">
          <div className={styles.content}>
            <SearchPeopleTab query={deferredQuery} />
          </div>
        </SwipeTabPanel>
      </SwipeTabs>
    </div>
  );
}
