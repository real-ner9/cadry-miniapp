import { memo, useEffect, useRef, useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BellRinging, BookmarkSimple, MagnifyingGlass, Sparkle } from "@phosphor-icons/react";
import { AiThinking } from "@/components/AiThinking/AiThinking";
import { PersonRow } from "@/components/PersonRow/PersonRow";
import { UpgradeCard } from "@/components/UpgradeCard/UpgradeCard";
import { usePlan } from "@/hooks/useBilling";
import { useSavedSearchMutations } from "@/hooks/useSavedSearches";
import { useSearch } from "@/hooks/useSearch";
import { useAISearchStore } from "@/stores/aiSearchStore";
import styles from "./SearchAITab.module.scss";

const SUGGESTION_KEYS = ["suggestion1", "suggestion2", "suggestion3", "suggestion4"] as const;

export const SearchAITab = memo(function SearchAITab() {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const query = useAISearchStore((s) => s.query);
  const setText = useAISearchStore((s) => s.setText);
  const expandedId = useAISearchStore((s) => s.expandedUserId);
  const setExpandedId = useAISearchStore((s) => s.setExpandedUserId);
  const searchNonce = useAISearchStore((s) => s.searchNonce);
  const submittedVacancyId = useAISearchStore((s) => s.submittedVacancyId);

  const { results, loading, ranking, aiLimitReached } = useSearch(query, {
    vacancyId: submittedVacancyId,
    nonce: searchNonce,
  });
  const { has } = usePlan();
  const { create: saveSearch } = useSavedSearchMutations();
  const [savedKey, setSavedKey] = useState<string | null>(null);
  const searchKey = `${query}|${submittedVacancyId ?? ""}`;
  const scrolledToUser = useRef(false);

  useEffect(() => {
    if (scrolledToUser.current || results.length === 0 || !expandedId) return;
    scrolledToUser.current = true;
    requestAnimationFrame(() => {
      document.querySelector(`[data-user-id="${expandedId}"]`)?.scrollIntoView({ block: "center" });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results.length]);

  const handleExpandChange = useCallback(
    (userId: string, expanded: boolean) => setExpandedId(expanded ? userId : null),
    [setExpandedId],
  );

  const hasSearched = searchNonce > 0;
  const showSuggestions = !hasSearched && !query;

  const handleSave = () => {
    if (!has("savedSearches")) {
      navigate("/plans");
      return;
    }
    saveSearch.mutate(
      { query, vacancyId: submittedVacancyId },
      { onSuccess: () => setSavedKey(searchKey), onError: () => navigate("/plans?limit=1") },
    );
  };

  const analysisLink = (userId: string) => {
    if (!has("deepAnalysis")) return "/plans";
    const params = new URLSearchParams();
    if (submittedVacancyId) params.set("vacancy", submittedVacancyId);
    if (query) params.set("q", query);
    return `/user/${userId}/analysis?${params}`;
  };

  return (
    <div className={styles.aiTab}>
      {showSuggestions && (
        <div className={styles.welcome}>
          <div className={styles.hero}>
            <span className={styles.heroIcon}>
              <Sparkle size={26} weight="fill" />
            </span>
            <h1 className={styles.heroTitle}>{t("search.heroTitle")}</h1>
            <p className={styles.heroText}>{t("search.heroText")}</p>
          </div>
          <div className={styles.suggestions}>
            <span className={styles.suggestionsLabel}>{t("search.tryLabel")}</span>
            {SUGGESTION_KEYS.map((key) => (
              <button key={key} type="button" className={styles.suggestionChip} onClick={() => setText(t(`search.${key}`))}>
                {t(`search.${key}`)}
              </button>
            ))}
          </div>
        </div>
      )}

      {hasSearched && !loading && aiLimitReached && (
        <div className={styles.banner}>
          <UpgradeCard plan="pro" title={t("upgrade.limit")} text={t("upgrade.searchLimit")} />
        </div>
      )}

      {hasSearched && !loading && results.length > 0 && ranking === "ai" && (
        <div className={styles.toolbar}>
          <button
            type="button"
            className={styles.toolbarBtn}
            onClick={handleSave}
            disabled={saveSearch.isPending || savedKey === searchKey}
          >
            <BookmarkSimple size={16} weight={savedKey === searchKey ? "fill" : "regular"} />
            {savedKey === searchKey ? t("savedSearches.saved") : t("savedSearches.save")}
          </button>
          <button
            type="button"
            className={styles.toolbarIcon}
            onClick={() => navigate("/saved-searches")}
            aria-label={t("savedSearches.title")}
          >
            <BellRinging size={18} />
          </button>
        </div>
      )}

      {hasSearched &&
        (loading && results.length === 0 ? (
          <div className={styles.aiList}>
            <AiThinking title={t("ai.thinking")} hint={t("ai.thinkingHint")} />
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className={styles.skeletonRowAi} />
            ))}
          </div>
        ) : results.length > 0 ? (
          <div className={styles.aiList}>
            {results.map((result) => (
              <PersonRow
                key={result.userId}
                user={result.user}
                score={result.score}
                matchReason={result.matchReason}
                details={result.details}
                analysisLink={analysisLink(result.userId)}
                analysisLocked={!has("deepAnalysis")}
                expandable
                initialExpanded={expandedId === result.userId}
                onExpandChange={(exp) => handleExpandChange(result.userId, exp)}
                fullUser={{
                  bio: result.user.bio,
                  experience: result.user.experience,
                  availability: result.user.availability,
                  resumeText: result.user.resumeText,
                }}
                onClick={() => navigate(`/user/${result.userId}`)}
              />
            ))}
          </div>
        ) : (
          !loading && (
            <div className={styles.aiEmpty}>
              <MagnifyingGlass size={48} />
              <h3>{t("search.noMatches")}</h3>
              <p>{t("search.noMatchesHint")}</p>
            </div>
          )
        ))}
    </div>
  );
});
