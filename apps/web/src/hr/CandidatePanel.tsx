import { useTranslation } from "react-i18next";
import { FilePdf, PaperPlaneTilt, X } from "@phosphor-icons/react";
import type {
  InterviewAnswer,
  MatchDetails,
  ShortlistStage,
  User,
} from "@cadry/types";
import { SHORTLIST_STAGES } from "@cadry/types";
import { Avatar } from "@/components/Avatar/Avatar";
import { VideoNoteCircle } from "@/components/VideoNoteCircle/VideoNoteCircle";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useShortlistMutations } from "@/hooks/useShortlist";
import { queryKeys } from "@/lib/queryKeys";
import styles from "./Hr.module.scss";

interface CandidatePanelProps {
  userId: string;
  /** Claude's (or the keyword) score and reason in the current context */
  score?: number;
  reason?: string;
  details?: MatchDetails;
  answers?: InterviewAnswer[];
  onClose?: () => void;
}

/** Everything about one candidate on one screen: answers first, then the intro, resume and stage. */
export function CandidatePanel({
  userId,
  score,
  reason,
  details,
  answers = [],
  onClose,
}: CandidatePanelProps) {
  const { t } = useTranslation();
  const { data: user } = useApiQuery<User>(
    queryKeys.profile.byId(userId),
    `/users/${userId}`,
  );
  const { upsert, remove, pending } = useShortlistMutations();

  if (!user) return <aside className={styles.panel} aria-busy="true" />;
  const name = user.name || user.tgUsername || t("common.unknown");
  const stage = user.shortlist?.stage ?? null;

  const setStage = (value: string) => {
    if (value === "") remove.mutate(user.id);
    else
      upsert.mutate({ candidateId: user.id, stage: value as ShortlistStage });
  };

  return (
    <aside className={styles.panel} aria-label={name}>
      <header className={styles.panelHead}>
        <Avatar
          src={user.thumbnailUrl ?? user.videoNoteThumbUrl}
          name={name}
          size="md"
        />
        <div className={styles.panelTitle}>
          <h2>{name}</h2>
          <span>{[user.title, user.location].filter(Boolean).join(" · ")}</span>
        </div>
        {score !== undefined && score > 0 && (
          <span className={styles.score}>{score}%</span>
        )}
        {onClose && (
          <button
            type="button"
            className={styles.iconButton}
            onClick={onClose}
            aria-label={t("common.close")}
          >
            <X size={18} />
          </button>
        )}
      </header>

      <div className={styles.panelActions}>
        <a
          className={`${styles.action} ${user.tgUsername ? "" : styles.actionDisabled}`}
          href={user.tgUsername ? `https://t.me/${user.tgUsername}` : undefined}
          target="_blank"
          rel="noopener noreferrer"
          aria-disabled={!user.tgUsername}
        >
          <PaperPlaneTilt size={16} weight="fill" />{" "}
          {t("profile.writeInTelegram")}
        </a>
        <label className={styles.stageSelect}>
          <span>{t("shortlist.stage")}</span>
          <select
            value={stage ?? ""}
            onChange={(e) => setStage(e.target.value)}
            disabled={pending}
          >
            <option value="">{t("hr.notSaved")}</option>
            {SHORTLIST_STAGES.map((s) => (
              <option key={s} value={s}>
                {t(`shortlist.stages.${s}`)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {reason && <p className={styles.reason}>{reason}</p>}
      {details && (
        <dl className={styles.details}>
          <dt>{t("ai.risks")}</dt>
          <dd>{details.risks}</dd>
          <dt>{t("hr.askAbout")}</dt>
          <dd>{details.askAbout}</dd>
        </dl>
      )}

      {answers.length > 0 && (
        <section className={styles.section}>
          <h3>{t("interview.answersTitle")}</h3>
          {answers.map((a) => (
            <div key={a.questionIndex} className={styles.answer}>
              <p className={styles.question}>
                {a.questionIndex + 1}. {a.question}
              </p>
              <div className={styles.answerBody}>
                <VideoNoteCircle
                  src={a.videoUrl}
                  poster={a.thumbUrl}
                  size="sm"
                  autoPlay={false}
                />
                <p className={a.transcript ? styles.transcript : styles.muted}>
                  {a.transcript ?? t("interview.noTranscript")}
                </p>
              </div>
            </div>
          ))}
        </section>
      )}

      <section className={styles.section}>
        <h3>{t("profile.intro")}</h3>
        {user.videoNoteUrl ? (
          <VideoNoteCircle
            src={user.videoNoteUrl}
            poster={user.videoNoteThumbUrl}
            size="md"
            autoPlay={false}
          />
        ) : (
          <p className={styles.muted}>{t("hr.noIntro")}</p>
        )}
      </section>

      <section className={styles.section}>
        <h3>{t("hr.about")}</h3>
        <p className={styles.meta}>
          {t("hr.experience", { count: user.experience })} ·{" "}
          {t(`availability.${user.availability}`)}
        </p>
        {user.skills.length > 0 && (
          <div className={styles.skills}>
            {user.skills.map((s) => (
              <span key={s}>{s}</span>
            ))}
          </div>
        )}
        {user.bio && <p className={styles.text}>{user.bio}</p>}
      </section>

      {(user.resumeText || user.resumeUrl) && (
        <section className={styles.section}>
          <h3>{t("profile.resume")}</h3>
          {user.resumeUrl && (
            <a
              className={styles.action}
              href={user.resumeUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <FilePdf size={16} /> {t("resume.download")}
            </a>
          )}
          {user.resumeText && (
            <p className={`${styles.text} ${styles.resume}`}>
              {user.resumeText}
            </p>
          )}
        </section>
      )}
    </aside>
  );
}
