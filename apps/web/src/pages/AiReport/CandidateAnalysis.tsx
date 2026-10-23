import { useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import type { ApiResponse, CandidateAnalysis as Analysis, User } from "@cadry/types";
import { AiThinking } from "@/components/AiThinking/AiThinking";
import { Avatar } from "@/components/Avatar/Avatar";
import { Button } from "@/components/Button/Button";
import { UpgradeCard } from "@/components/UpgradeCard/UpgradeCard";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { useHeader } from "@/hooks/useHeader";
import { apiFetch, isPlanLimitError } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import styles from "./AiReport.module.scss";

/** Max: deep AI analysis of one candidate, optionally for a vacancy or free-text request. */
export function CandidateAnalysis() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const [params] = useSearchParams();
  const vacancyId = params.get("vacancy");
  const query = params.get("q");
  const goBack = useBackNavigation(`/user/${id}`);

  useHeader({ title: t("ai.analysisTitle"), onBack: goBack }, [goBack, t]);

  const { data: user } = useApiQuery<User>(queryKeys.profile.byId(id!), `/users/${id}`, { enabled: !!id });
  const { data: vacancy } = useApiQuery<{ title: string }>(
    queryKeys.vacancies.byId(vacancyId ?? ""),
    `/vacancies/${vacancyId}`,
    { enabled: !!vacancyId },
  );

  const analysis = useQuery({
    queryKey: ["ai", "analysis", id, vacancyId, query],
    queryFn: () =>
      apiFetch<ApiResponse<Analysis>>("/ai/analysis", {
        method: "POST",
        body: JSON.stringify({ candidateId: id, vacancyId, query }),
      }).then((r) => r.data!),
    enabled: !!id,
    staleTime: Infinity,
    retry: false,
  });

  const name = user?.name || user?.tgUsername || t("common.unknown");
  const role = vacancy?.title ?? query;

  return (
    <div className={styles.page}>
      <div className={styles.content}>
        <p className={styles.context}>{role ? t("ai.forRole", { role }) : t("ai.noRole")}</p>

        {analysis.isLoading ? (
          <AiThinking title={t("ai.analyzing")} hint={t("ai.thinkingHint")} />
        ) : isPlanLimitError(analysis.error) ? (
          <UpgradeCard plan="max" text={t("plans.feature.deepAnalysis")} />
        ) : analysis.error || !analysis.data ? (
          <div className={styles.error}>
            <p>{t("ai.error")}</p>
            <Button variant="secondary" onClick={() => analysis.refetch()}>
              {t("common.retry")}
            </Button>
          </div>
        ) : (
          <AnalysisBody analysis={analysis.data} user={user} name={name} />
        )}
      </div>
    </div>
  );
}

function AnalysisBody({ analysis, user, name }: { analysis: Analysis; user?: User; name: string }) {
  const { t } = useTranslation();
  return (
    <>
      <div className={styles.hero}>
        <Avatar src={user?.thumbnailUrl ?? user?.videoNoteThumbUrl ?? null} name={name} size="lg" />
        <div className={styles.heroText}>
          <span className={styles.heroName}>{name}</span>
          {user?.title && <span className={styles.heroSub}>{user.title}</span>}
        </div>
        <div className={styles.score} aria-label={`${t("ai.fit")} ${analysis.fitScore}%`}>
          <strong>{analysis.fitScore}%</strong>
        </div>
      </div>

      <section className={styles.section}>
        <h3 className={styles.sectionTitle}>{t("ai.summary")}</h3>
        <p className={styles.text}>{analysis.summary}</p>
      </section>

      <ListSection title={t("ai.strengths")} items={analysis.strengths} tone="good" />
      <ListSection title={t("ai.risks")} items={analysis.risks} tone="bad" />
      <ListSection title={t("ai.inconsistencies")} items={analysis.inconsistencies} tone="bad" />
      <ListSection title={t("ai.questions")} items={analysis.interviewQuestions} ordered />

      <section className={`${styles.section} ${styles.accent}`}>
        <h3 className={styles.sectionTitle}>{t("ai.verdict")}</h3>
        <p className={styles.text}>{analysis.verdict}</p>
      </section>
    </>
  );
}

export function ListSection({
  title,
  items,
  tone,
  ordered,
}: {
  title: string;
  items: string[];
  tone?: "good" | "bad";
  ordered?: boolean;
}) {
  if (items.length === 0) return null;
  const List = ordered ? "ol" : "ul";
  return (
    <section className={`${styles.section} ${tone ? styles[tone] : ""}`}>
      <h3 className={styles.sectionTitle}>{title}</h3>
      <List className={styles.list}>
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </List>
    </section>
  );
}
