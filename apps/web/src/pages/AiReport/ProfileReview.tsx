import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import type { ApiResponse, ProfileReview as Review } from "@cadry/types";
import { AiThinking } from "@/components/AiThinking/AiThinking";
import { Button } from "@/components/Button/Button";
import { UpgradeCard } from "@/components/UpgradeCard/UpgradeCard";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { useHeader } from "@/hooks/useHeader";
import { apiFetch, isPlanLimitError } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import { ListSection } from "./CandidateAnalysis";
import styles from "./AiReport.module.scss";

/** Any plan: AI review of the viewer's own profile with concrete fixes. */
export function ProfileReview() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const goBack = useBackNavigation("/profile");
  const user = useAuthStore((s) => s.user);

  useHeader({ title: t("review.title"), onBack: goBack }, [goBack, t]);

  const review = useQuery({
    // updatedAt in the key: an edited profile gets a fresh review
    queryKey: ["ai", "profileReview", user?.updatedAt],
    queryFn: () =>
      apiFetch<ApiResponse<Review>>("/ai/profile-review", { method: "POST" }).then((r) => r.data!),
    staleTime: Infinity,
    retry: false,
  });

  return (
    <div className={styles.page}>
      <div className={styles.content}>
        {review.isLoading ? (
          <AiThinking title={t("review.loading")} hint={t("ai.thinkingHint")} />
        ) : isPlanLimitError(review.error) ? (
          <UpgradeCard plan="pro" title={t("upgrade.limit")} text={t("review.ctaHint")} />
        ) : review.error || !review.data ? (
          <div className={styles.error}>
            <p>{t("ai.error")}</p>
            <Button variant="secondary" onClick={() => review.refetch()}>
              {t("common.retry")}
            </Button>
          </div>
        ) : (
          <>
            <div className={styles.hero}>
              <div className={styles.heroText}>
                <span className={styles.heroName}>{t("review.score")}</span>
                <span className={styles.text}>{review.data.summary}</span>
              </div>
              <div className={styles.score}>
                <strong>{review.data.score}</strong>
                <span>/ 100</span>
              </div>
            </div>
            <ListSection title={t("review.strengths")} items={review.data.strengths} tone="good" />
            <ListSection title={t("review.improvements")} items={review.data.improvements} tone="bad" ordered />
            <div className={styles.actions}>
              <Button variant="primary" onClick={() => navigate("/profile/edit")}>
                {t("review.edit")}
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
