import { memo, useEffect, useRef, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { PersonRow } from "@/components/PersonRow/PersonRow";
import { VacancyFilterChips } from "@/components/VacancyFilterChips/VacancyFilterChips";
import { useSearch } from "@/hooks/useSearch";
import { useAISearchStore } from "@/stores/aiSearchStore";
import styles from "./SearchAITab.module.scss";

const SUGGESTION_KEYS = ["suggestion1", "suggestion2", "suggestion3", "suggestion4", "suggestion5"] as const;

export const SearchAITab = memo(function SearchAITab() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const query = useAISearchStore((s) => s.query);
  const setText = useAISearchStore((s) => s.setText);
  const expandedId = useAISearchStore((s) => s.expandedUserId);
  const setExpandedId = useAISearchStore((s) => s.setExpandedUserId);
  const vacancyId = useAISearchStore((s) => s.vacancyId);
  const setVacancyId = useAISearchStore((s) => s.setVacancyId);
  const searchNonce = useAISearchStore((s) => s.searchNonce);
  const submittedVacancyId = useAISearchStore((s) => s.submittedVacancyId);

  // Hydrate vacancy filter from URL (e.g. "AI Match" button on a vacancy)
  useEffect(() => {
    const urlVacancy = searchParams.get("vacancy");
    if (urlVacancy && urlVacancy !== vacancyId) setVacancyId(urlVacancy);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const { results, loading } = useSearch(query, { vacancyId: submittedVacancyId, nonce: searchNonce });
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

  return (
    <div className={styles.aiTab}>
      <div className={styles.filtersWrap}>
        <VacancyFilterChips vacancyId={vacancyId} onSelectVacancy={setVacancyId} />
      </div>

      {showSuggestions && (
        <div className={styles.suggestions}>
          <span className={styles.suggestionsLabel}>{t("search.tryLabel")}</span>
          {SUGGESTION_KEYS.map((key) => (
            <button key={key} type="button" className={styles.suggestionChip} onClick={() => setText(t(`search.${key}`))}>
              {t(`search.${key}`)}
            </button>
          ))}
        </div>
      )}

      {hasSearched &&
        (loading && results.length === 0 ? (
          <div className={styles.aiList}>
            {Array.from({ length: 6 }).map((_, i) => (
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
