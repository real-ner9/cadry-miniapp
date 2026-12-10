import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Avatar } from "@/components/Avatar/Avatar";
import { Button } from "@/components/Button/Button";
import { VideoNoteCircle } from "@/components/VideoNoteCircle/VideoNoteCircle";
import { useApplicants } from "@/hooks/useApplicants";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { useHeader } from "@/hooks/useHeader";
import styles from "./ApplicantAnswers.module.scss";

/** Vacancy owner: one applicant's video-note answers with transcripts, read first, watch if interested. */
export function ApplicantAnswers() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { id: vacancyId, userId } = useParams<{ id: string; userId: string }>();
  const goBack = useBackNavigation(`/?tab=people&vacancy=${vacancyId}`);
  const { data: applicants, isLoading } = useApplicants(vacancyId ?? null);
  const applicant = applicants?.find((a) => a.userId === userId);
  const name = applicant?.user.name || applicant?.user.tgUsername || t("common.unknown");

  useHeader({ title: t("interview.answersTitle"), onBack: goBack }, [goBack, t]);

  if (isLoading) return <div className={styles.page} />;
  if (!applicant) {
    return (
      <div className={styles.page}>
        <div className={styles.content}>
          <p className={styles.muted}>{t("interview.notFound")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.content}>
        <div className={styles.hero}>
          <Avatar src={applicant.user.thumbnailUrl ?? applicant.user.videoNoteThumbUrl} name={name} size="md" />
          <div className={styles.heroText}>
            <span className={styles.name}>{name}</span>
            {applicant.user.title && <span className={styles.sub}>{applicant.user.title}</span>}
          </div>
          {applicant.aiScored && <span className={styles.score}>{applicant.score}%</span>}
        </div>
        {applicant.aiScored && applicant.matchReason && <p className={styles.reason}>{applicant.matchReason}</p>}

        {applicant.answers.map((a) => (
          <section key={a.questionIndex} className={styles.answer}>
            <h3 className={styles.question}>
              {a.questionIndex + 1}. {a.question}
            </h3>
            <div className={styles.answerBody}>
              <VideoNoteCircle src={a.videoUrl} poster={a.thumbUrl} size="sm" autoPlay={false} />
              <p className={a.transcript ? styles.transcript : styles.muted}>
                {a.transcript ?? t("interview.noTranscript")}
              </p>
            </div>
          </section>
        ))}

        <Button variant="secondary" onClick={() => navigate(`/user/${applicant.userId}?vacancy=${vacancyId}`)}>
          {t("interview.openProfile")}
        </Button>
      </div>
    </div>
  );
}
