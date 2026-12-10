import { memo, useEffect, useRef, useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  BellRinging,
  BookmarkSimple,
  CheckSquare,
  LockSimple,
  MagnifyingGlass,
  Scales,
  Sparkle,
  Square,
} from "@phosphor-icons/react";
import { Avatar } from "@/components/Avatar/Avatar";
import { ScoreBadge } from "@/components/ScoreBadge/ScoreBadge";
import { AiThinking } from "@/components/AiThinking/AiThinking";
import { PersonRow } from "@/components/PersonRow/PersonRow";
import { UpgradeCard } from "@/components/UpgradeCard/UpgradeCard";
import { usePlan } from "@/hooks/useBilling";
import { useSavedSearchMutations } from "@/hooks/useSavedSearches";
import { useSearch } from "@/hooks/useSearch";
import { useAISearchStore } from "@/stores/aiSearchStore";
import { useOpenPlans } from "@/hooks/useOpenPlans";
import styles from "./SearchAITab.module.scss";

const COMPARE_MAX = 4;

export const SearchAITab = memo(function SearchAITab() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const openPlans = useOpenPlans();

  const query = useAISearchStore((s) => s.query);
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

  // Comparing is about one search: pick 2-4 of its results, the request is the role.
  // null = the normal list; a Set = picking.
  const [picked, setPicked] = useState<Set<string> | null>(null);
  useEffect(() => setPicked(null), [searchKey, searchNonce]);
  const togglePick = (id: string) =>
    setPicked((prev) => {
      if (!prev) return prev;
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < COMPARE_MAX) next.add(id);
      return next;
    });
  const runCompare = () => {
    if (!picked) return;
    const params = new URLSearchParams({ ids: [...picked].join(",") });
    if (query) params.set("q", query);
    if (submittedVacancyId) params.set("vacancy", submittedVacancyId);
    navigate(`/compare?${params}`, {
      state: {
        people: results.filter((r) => picked.has(r.userId)).map((r) => r.user),
      },
    });
  };

  useEffect(() => {
    if (scrolledToUser.current || results.length === 0 || !expandedId) return;
    scrolledToUser.current = true;
    requestAnimationFrame(() => {
      document
        .querySelector(`[data-user-id="${expandedId}"]`)
        ?.scrollIntoView({ block: "center" });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [results.length]);

  const handleExpandChange = useCallback(
    (userId: string, expanded: boolean) =>
      setExpandedId(expanded ? userId : null),
    [setExpandedId],
  );

  const hasSearched = searchNonce > 0;
  const showWelcome = !hasSearched && !query;

  const handleSave = () => {
    if (!has("savedSearches")) {
      openPlans();
      return;
    }
    saveSearch.mutate(
      { query, vacancyId: submittedVacancyId },
      {
        onSuccess: () => setSavedKey(searchKey),
        onError: () => openPlans({ limit: true }),
      },
    );
  };

  const analysisLink = (userId: string) => {
    if (!has("deepAnalysis")) return undefined;
    const params = new URLSearchParams();
    if (submittedVacancyId) params.set("vacancy", submittedVacancyId);
    if (query) params.set("q", query);
    return `/user/${userId}/analysis?${params}`;
  };

  return (
    <div className={styles.aiTab}>
      {showWelcome && (
        <div className={styles.welcome}>
          <div className={styles.hero}>
            <span className={styles.heroIcon}>
              <Sparkle size={26} weight="fill" />
            </span>
            <h1 className={styles.heroTitle}>{t("search.heroTitle")}</h1>
            <p className={styles.heroText}>{t("search.heroText")}</p>
          </div>
        </div>
      )}

      {hasSearched && !loading && aiLimitReached && (
        <div className={styles.banner}>
          <UpgradeCard
            plan="pro"
            title={t("upgrade.limit")}
            text={t("upgrade.searchLimit")}
          />
        </div>
      )}

      {hasSearched && !loading && picked && (
        <div className={styles.toolbar}>
          <span className={styles.pickHint}>{t("compare.pick")}</span>
          <button
            type="button"
            className={styles.toolbarBtn}
            onClick={() => setPicked(null)}
          >
            {t("compare.cancel")}
          </button>
          <button
            type="button"
            className={`${styles.toolbarBtn} ${styles.runBtn}`}
            disabled={picked.size < 2}
            onClick={runCompare}
          >
            {t("compare.run", { count: picked.size })}
          </button>
        </div>
      )}

      {hasSearched &&
        !loading &&
        !picked &&
        (ranking === "ai" || results.length >= 2) &&
        results.length > 0 && (
          <div className={styles.toolbar}>
            {ranking === "ai" && (
              <>
                <button
                  type="button"
                  className={styles.toolbarBtn}
                  onClick={handleSave}
                  disabled={saveSearch.isPending || savedKey === searchKey}
                >
                  <BookmarkSimple
                    size={16}
                    weight={savedKey === searchKey ? "fill" : "regular"}
                  />
                  {savedKey === searchKey
                    ? t("savedSearches.saved")
                    : t("savedSearches.save")}
                </button>
                <button
                  type="button"
                  className={styles.toolbarIcon}
                  onClick={() => navigate("/saved-searches")}
                  aria-label={t("savedSearches.title")}
                >
                  <BellRinging size={18} />
                </button>
              </>
            )}
            {results.length >= 2 && (
              <button
                type="button"
                className={`${styles.toolbarBtn} ${styles.compareBtn}`}
                onClick={() =>
                  has("compare") ? setPicked(new Set()) : openPlans()
                }
              >
                {has("compare") ? (
                  <Scales size={16} />
                ) : (
                  <LockSimple size={14} />
                )}
                {t("compare.start")}
              </button>
            )}
          </div>
        )}

      {hasSearched &&
        (loading && results.length === 0 ? (
          <AiThinking
            fill
            title={t("ai.thinking")}
            steps={[t("ai.step1"), t("ai.step2"), t("ai.step3"), t("ai.step4")]}
            hint={t("ai.thinkingHint")}
          />
        ) : results.length > 0 && picked ? (
          <div className={styles.aiList}>
            {results.map((result) => {
              const on = picked.has(result.userId);
              const name =
                result.user.name ||
                result.user.tgUsername ||
                t("common.unknown");
              return (
                <button
                  key={result.userId}
                  type="button"
                  className={styles.pickRow}
                  aria-pressed={on}
                  onClick={() => togglePick(result.userId)}
                >
                  {on ? (
                    <CheckSquare
                      size={22}
                      weight="fill"
                      className={styles.pickOn}
                    />
                  ) : (
                    <Square size={22} className={styles.pickOff} />
                  )}
                  <Avatar
                    src={
                      result.user.thumbnailUrl ??
                      result.user.videoNoteThumbUrl ??
                      null
                    }
                    name={name}
                    size="md"
                  />
                  <span className={styles.pickInfo}>
                    <span className={styles.pickName}>{name}</span>
                    <span className={styles.pickTitle}>
                      {result.user.title}
                    </span>
                  </span>
                  {result.score != null && <ScoreBadge score={result.score} />}
                </button>
              );
            })}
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
                onClick={() => navigate(`/user/${result.userId}${submittedVacancyId ? `?vacancy=${submittedVacancyId}` : ""}`)}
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
