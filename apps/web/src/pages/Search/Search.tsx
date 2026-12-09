import { useState, useEffect, useDeferredValue } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Users, Sparkle } from "@phosphor-icons/react";
import { SearchDock } from "@/components/SearchDock/SearchDock";
import { VacancyFilterChips } from "@/components/VacancyFilterChips/VacancyFilterChips";
import { SearchPeopleTab } from "./SearchPeopleTab";
import { SearchAITab } from "./SearchAITab";
import { useAISearchStore } from "@/stores/aiSearchStore";
import styles from "./Search.module.scss";

type Mode = "ai" | "people";

/** Home screen: AI candidate match + keyword people search, typed into one field docked at the bottom. */
export function Search() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const [mode, setMode] = useState<Mode>(() => (searchParams.get("tab") === "people" ? "people" : "ai"));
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
    const urlVacancy = searchParams.get("vacancy");
    if (urlVacancy) setVacancyId(urlVacancy);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const deferredQuery = useDeferredValue(query);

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

  const isAi = mode === "ai";
  const canSubmit = !!aiText.trim() || !!vacancyId;

  const modeSwitch = (
    <div className={styles.modes}>
      {(
        [
          ["ai", t("search.tabAi"), Sparkle],
          ["people", t("search.tabPeople"), Users],
        ] as const
      ).map(([id, label, Icon]) => (
        <button
          key={id}
          type="button"
          className={`${styles.mode} ${mode === id ? styles.modeActive : ""}`}
          onClick={() => setMode(id)}
          aria-label={label}
          aria-pressed={mode === id}
        >
          <Icon size={18} weight={mode === id ? "fill" : "regular"} />
        </button>
      ))}
    </div>
  );

  return (
    <div className={styles.search}>
      <div className={styles.content}>{isAi ? <SearchAITab /> : <SearchPeopleTab query={deferredQuery} vacancyId={vacancyId} />}</div>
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
        leading={modeSwitch}
        above={<VacancyFilterChips vacancyId={vacancyId} onSelectVacancy={setVacancyId} />}
      />
    </div>
  );
}
