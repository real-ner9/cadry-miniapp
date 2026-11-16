import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { VideoCamera } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import type {
  ApiResponse,
  VacancyDetail as VacancyDetailType,
} from "@cadry/types";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { Avatar } from "@/components/Avatar/Avatar";
import { VacancyActions } from "@/components/VacancyActions/VacancyActions";
import { ReportButton } from "@/components/ReportButton/ReportButton";
import { useAuthStore } from "@/stores/authStore";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { useHeader } from "@/hooks/useHeader";
import { useVacancyTimeAgo } from "@/hooks/useVacancyTimeAgo";
import styles from "./VacancyDetail.module.scss";

export function VacancyDetail() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const goBack = useBackNavigation("/jobs");
  const timeAgo = useVacancyTimeAgo();
  const viewerId = useAuthStore((s) => s.user?.id);

  useHeader({ title: t("jobs.vacancy"), onBack: goBack }, [goBack, t]);

  const { data: vacancy, isLoading } = useQuery({
    queryKey: queryKeys.vacancies.byId(id!),
    queryFn: () =>
      apiFetch<ApiResponse<VacancyDetailType>>(`/vacancies/${id}`).then(
        (r) => r.data ?? null,
      ),
    enabled: !!id,
  });

  if (isLoading) {
    return (
      <div className={styles.page}>
        <div className={styles.loading}>
          <div className={styles.spinner} />
        </div>
      </div>
    );
  }

  if (!vacancy) {
    return (
      <div className={styles.page}>
        <div className={styles.notFound}>{t("jobs.notFound")}</div>
      </div>
    );
  }

  const authorName =
    vacancy.author.name || vacancy.author.tgUsername || t("jobs.anonymous");
  const openAuthor = () => navigate(`/user/${vacancy.author.id}`);

  return (
    <div className={styles.page}>
      <div className={styles.content}>
        <div className={styles.titleRow}>
          <h1 className={styles.vacancyTitle}>{vacancy.title}</h1>
          <span className={`${styles.badge} ${styles[vacancy.type]}`}>
            {t(`jobs.${vacancy.type}`)}
          </span>
        </div>

        <div className={styles.metaRow}>
          {vacancy.location && <span>{vacancy.location}</span>}
          <span>{timeAgo(vacancy.createdAt)}</span>
        </div>

        <div
          className={styles.authorCard}
          onClick={openAuthor}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              openAuthor();
            }
          }}
          role="button"
          tabIndex={0}
        >
          <Avatar
            src={
              vacancy.author.thumbnailUrl ?? vacancy.author.videoNoteThumbUrl
            }
            name={authorName}
            size="md"
            className={styles.authorAvatar}
          />
          <div className={styles.authorInfo}>
            <span className={styles.authorName}>{authorName}</span>
            {vacancy.author.title && (
              <span className={styles.authorTitle}>{vacancy.author.title}</span>
            )}
          </div>
        </div>

        <p className={styles.descriptionFull}>{vacancy.description}</p>

        {vacancy.questions.length > 0 && (
          <section className={styles.questions}>
            <h2 className={styles.questionsTitle}>
              <VideoCamera size={18} weight="fill" />
              {t("interview.vacancyQuestions")}
            </h2>
            <ol className={styles.questionList}>
              {vacancy.questions.map((q) => (
                <li key={q}>{q}</li>
              ))}
            </ol>
            {vacancy.userId !== viewerId && (
              <p className={styles.questionsHint}>
                {t("interview.howItWorks")}
              </p>
            )}
          </section>
        )}

        <VacancyActions
          vacancyId={vacancy.id}
          vacancyUserId={vacancy.userId}
          applicationCount={vacancy.applicationCount}
          questionCount={vacancy.questions.length}
          showEdit
        />
        {vacancy.userId !== viewerId && (
          <ReportButton targetType="vacancy" targetId={vacancy.id} />
        )}
      </div>
    </div>
  );
}
