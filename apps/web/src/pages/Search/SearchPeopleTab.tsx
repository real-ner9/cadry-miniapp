import { memo, useEffect, useRef, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { PersonRow } from "@/components/PersonRow/PersonRow";
import { usePeopleSearch } from "@/hooks/usePeopleSearch";
import { useApplicants } from "@/hooks/useApplicants";
import { usePlan } from "@/hooks/useBilling";
import { UpgradeCard } from "@/components/UpgradeCard/UpgradeCard";
import { PersonListSkeleton } from "@/components/Skeleton/PersonListSkeleton";
import styles from "./SearchPeopleTab.module.scss";

function Spinner() {
  return (
    <svg className={styles.spinner} width="24" height="24" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" fill="none" opacity="0.25" />
      <path fill="currentColor" d="M12 2a10 10 0 0 1 10 10h-3a7 7 0 0 0-7-7V2z" opacity="0.75" />
    </svg>
  );
}

function KeywordContent({ query }: { query: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { results, loading, hasMore, loadMore } = usePeopleSearch(query);
  const sentinelRef = useRef<HTMLDivElement>(null);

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
    <>
      {loading && results.length === 0 ? (
        <div className={styles.list}>
          <PersonListSkeleton count={8} />
        </div>
      ) : results.length > 0 ? (
        <div className={styles.list}>
          {results.map((user) => (
            <PersonRow key={user.id} user={user} onClick={() => navigate(`/user/${user.id}`)} />
          ))}
        </div>
      ) : (
        !loading && (
          <div className={styles.empty}>
            <MagnifyingGlass size={48} />
            <p>{t("search.noUsers")}</p>
          </div>
        )
      )}

      <div ref={sentinelRef} className={styles.sentinel} />

      {loading && results.length > 0 && (
        <div className={styles.loadingMore}>
          <Spinner />
        </div>
      )}
    </>
  );
}

function ApplicantsList({ vacancyId }: { vacancyId: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: applicants, isLoading } = useApplicants(vacancyId);
  const { has } = usePlan();

  if (isLoading) {
    return (
      <div className={styles.list}>
        <PersonListSkeleton count={5} />
      </div>
    );
  }

  if (!applicants || applicants.length === 0) {
    return (
      <div className={styles.empty}>
        <p>{t("search.noApplicants")}</p>
      </div>
    );
  }

  return (
    <>
      {!has("applicantScoring") && (
        <div className={styles.upsell}>
          <UpgradeCard plan="pro" text={t("plans.feature.applicantScoring")} />
        </div>
      )}
      <div className={styles.list}>
        {applicants.map((a) => (
          <PersonRow
            key={a.userId}
            user={a.user}
            // A number is shown only when AI read the application: a keyword overlap of "7%" explains nothing
            score={a.aiScored ? a.score || undefined : undefined}
            note={a.aiScored ? a.matchReason : undefined}
            badge={a.answers.length > 0 ? t("interview.answersBadge", { count: a.answers.length }) : undefined}
            onClick={() => navigate(a.answers.length > 0 ? `/vacancy/${vacancyId}/applicant/${a.userId}` : `/user/${a.userId}?vacancy=${vacancyId}`)}
          />
        ))}
      </div>
    </>
  );
}

/** Everyone by keyword, or the applicants of the vacancy picked in the chips above the search field. */
export const SearchPeopleTab = memo(function SearchPeopleTab({ query, vacancyId }: { query: string; vacancyId: string | null }) {
  return <div className={styles.peopleTab}>{vacancyId ? <ApplicantsList vacancyId={vacancyId} /> : <KeywordContent query={query} />}</div>;
});
