import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import type { ApiResponse, CompareResult } from "@cadry/types";
import { AiThinking } from "@/components/AiThinking/AiThinking";
import { Avatar } from "@/components/Avatar/Avatar";
import { Button } from "@/components/Button/Button";
import { UpgradeCard } from "@/components/UpgradeCard/UpgradeCard";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { useHeader } from "@/hooks/useHeader";
import { useShortlist } from "@/hooks/useShortlist";
import { apiFetch, isPlanLimitError } from "@/lib/api";
import styles from "./AiReport.module.scss";

/** Who is compared, handed over by the list they were picked in (router state). */
export interface ComparePerson {
  id: string;
  name: string | null;
  tgUsername: string | null;
  title: string;
  thumbnailUrl: string | null;
  videoNoteThumbUrl?: string | null;
}

/**
 * Max: AI comparison of 2-4 candidates picked from one search's results
 * (?ids=a,b,c&q=<request>&vacancy=<id>): the request or vacancy is the role they
 * are compared for.
 */
export function Compare() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const ids = (params.get("ids") ?? "").split(",").filter(Boolean).slice(0, 4);
  const query = params.get("q") ?? "";
  const vacancyId = params.get("vacancy") ?? "";
  const goBack = useBackNavigation("/");
  const picked = (useLocation().state as { people?: ComparePerson[] } | null)?.people;
  const { data: shortlist } = useShortlist();

  useHeader({ title: t("ai.compareTitle"), onBack: goBack }, [goBack, t]);

  const result = useQuery({
    queryKey: ["ai", "compare", ids.join(","), query, vacancyId],
    queryFn: () =>
      apiFetch<ApiResponse<CompareResult>>("/ai/compare", {
        method: "POST",
        body: JSON.stringify({ userIds: ids, ...(query && { query }), ...(vacancyId && { vacancyId }) }),
      }).then((r) => r.data!),
    enabled: ids.length >= 2,
    staleTime: Infinity,
    retry: false,
  });

  const people = new Map<string, ComparePerson>([
    ...(shortlist ?? []).map((e) => [e.candidateId, e.user] as [string, ComparePerson]),
    ...(picked ?? []).map((p) => [p.id, p] as [string, ComparePerson]),
  ]);

  return (
    <div className={styles.page}>
      <div className={styles.content}>
        {result.isLoading ? (
          <AiThinking title={t("ai.comparing")} hint={t("ai.thinkingHint")} />
        ) : isPlanLimitError(result.error) ? (
          <UpgradeCard plan="max" text={t("plans.feature.compare")} />
        ) : result.error || !result.data ? (
          <div className={styles.error}>
            <p>{ids.length < 2 ? t("compare.pick") : t("ai.error")}</p>
            {ids.length >= 2 && (
              <Button variant="secondary" onClick={() => result.refetch()}>
                {t("common.retry")}
              </Button>
            )}
          </div>
        ) : (
          <>
            <section className={styles.section}>
              {result.data.ranking.map((r, i) => {
                const person = people.get(r.userId);
                const name = person?.name || person?.tgUsername || t("common.unknown");
                return (
                  <button
                    key={r.userId}
                    type="button"
                    className={`${styles.rankRow} ${i === 0 ? styles.first : ""}`}
                    onClick={() => navigate(`/user/${r.userId}${vacancyId ? `?vacancy=${vacancyId}` : ""}`)}
                  >
                    <span className={styles.rank}>{r.rank}</span>
                    <Avatar src={person?.thumbnailUrl ?? person?.videoNoteThumbUrl ?? null} name={name} size="md" />
                    <span className={styles.rankBody}>
                      <span className={styles.heroName}>{name}</span>
                      {person?.title && <span className={styles.heroSub}>{person.title}</span>}
                      <span className={styles.text}>{r.summary}</span>
                    </span>
                  </button>
                );
              })}
            </section>

            <section className={`${styles.section} ${styles.accent}`}>
              <h3 className={styles.sectionTitle}>{t("ai.recommendation")}</h3>
              <p className={styles.text}>{result.data.recommendation}</p>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
