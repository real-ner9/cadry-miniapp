import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BookmarkSimple,
  FilePdf,
  PaperPlaneTilt,
  Sparkle,
  X,
} from "@phosphor-icons/react";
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
import { PdfView } from "@/components/PdfView/PdfView";
import { queryKeys } from "@/lib/queryKeys";
import { ScoreMeter, stageClass } from "./parts";
import { useWriteTo } from "@/hooks/useWriteTo";
import styles from "./Hr.module.scss";

interface CandidatePanelProps {
  userId: string;
  /** Claude's (or the keyword) score and reason in the current context */
  score?: number;
  reason?: string;
  details?: MatchDetails;
  answers?: InterviewAnswer[];
  /** The vacancy this candidate is looked at for: "write" is about it without asking */
  vacancyId?: string;
  onClose?: () => void;
}

type Tab = "answers" | "profile" | "resume";

/**
 * Everything about one candidate: a fixed header with contact and stage, the
 * AI's reading, then answers / profile / resume as tabs. It scrolls on its own.
 */
export function CandidatePanel({
  userId,
  score,
  reason,
  details,
  answers = [],
  vacancyId,
  onClose,
}: CandidatePanelProps) {
  const { t } = useTranslation();
  const { data: user } = useApiQuery<User>(
    queryKeys.profile.byId(userId),
    `/users/${userId}`,
  );
  const { upsert, remove, pending } = useShortlistMutations();
  const { write, sheet: writeSheet } = useWriteTo(vacancyId);
  const [tab, setTab] = useState<Tab>(
    answers.length > 0 ? "answers" : "profile",
  );

  if (!user) return <aside className={styles.panel} aria-busy="true" />;
  const name = user.name || user.tgUsername || t("common.unknown");
  const contact = user.contact?.status ?? "none";
  const stage = user.shortlist?.stage ?? null;
  const hasResume = Boolean(user.resumeText || user.resumeUrl);
  const resumeText = user.resumeText ? (
    <p className={styles.text}>{user.resumeText}</p>
  ) : (
    <p className={styles.muted}>{t("hr.resumeOnlyFile")}</p>
  );

  const setStage = (value: ShortlistStage) => {
    if (value !== stage) upsert.mutate({ candidateId: user.id, stage: value });
  };

  const tabs: { id: Tab; label: string; show: boolean }[] = [
    {
      id: "answers",
      label: `${t("interview.answersTitle")} · ${answers.length}`,
      show: answers.length > 0,
    },
    { id: "profile", label: t("hr.tabs.profile"), show: true },
    { id: "resume", label: t("profile.resume"), show: hasResume },
  ];

  return (
    <aside className={styles.panel} aria-label={name}>
      <div className={styles.panelHeader}>
        <div className={styles.panelIdentity}>
          <Avatar
            src={user.thumbnailUrl ?? user.videoNoteThumbUrl}
            name={name}
            className={styles.panelAvatar}
          />
          <div className={styles.panelTitle}>
            <h2>{name}</h2>
            <span>
              {[user.title, user.location].filter(Boolean).join(" · ")}
            </span>
          </div>
          {score !== undefined && score > 0 && <ScoreMeter score={score} />}
          {onClose && (
            <button
              type="button"
              className={styles.iconButton}
              onClick={onClose}
              aria-label={t("common.close")}
              title={`${t("common.close")} (Esc)`}
            >
              <X size={18} />
            </button>
          )}
        </div>

        <div className={styles.panelActions}>
          {/* The username is hidden until contacts are open: an applicant's open on the first message, others get a request */}
          <button
            type="button"
            className={styles.primaryButton}
            disabled={contact === "sent"}
            onClick={() => write({ id: user.id, name, tgUsername: user.tgUsername })}
          >
            <PaperPlaneTilt size={16} weight="fill" />
            {contact === "open" ? t("profile.writeInTelegram") : contact === "sent" ? t("contact.sentButton") : t("contact.write")}
          </button>
          {writeSheet}
          {user.resumeUrl && (
            <a
              className={styles.ghostButton}
              href={user.resumeUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <FilePdf size={16} /> {t("resume.download")}
            </a>
          )}
          <button
            type="button"
            className={`${styles.ghostButton} ${styles.saveButton} ${stage ? styles.saved : ""}`}
            onClick={() =>
              stage
                ? remove.mutate(user.id)
                : upsert.mutate({ candidateId: user.id, stage: "new" })
            }
            disabled={pending}
            aria-label={stage ? t("hr.removeFromShortlist") : t("hr.save")}
            title={stage ? t("hr.removeFromShortlist") : t("hr.save")}
          >
            <BookmarkSimple size={16} weight={stage ? "fill" : "regular"} />
            {stage ? t("hr.saved") : t("hr.save")}
          </button>
        </div>

        <div className={styles.stagePicker}>
          <div
            className={styles.stageButtons}
            role="group"
            aria-label={t("shortlist.stage")}
          >
            {SHORTLIST_STAGES.map((s) => (
              <button
                key={s}
                type="button"
                className={`${styles.stageButton} ${styles[stageClass(s)]} ${stage === s ? styles.stageOn : ""}`}
                aria-pressed={stage === s}
                disabled={pending}
                onClick={() => setStage(s)}
              >
                {t(`shortlist.stages.${s}`)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className={styles.panelBody}>
        {(reason || details) && (
          <section className={styles.aiCard}>
            <h3>
              <Sparkle size={14} weight="fill" /> {t("hr.aiAssessment")}
            </h3>
            {reason && <p>{reason}</p>}
            {details && (
              <dl>
                <div>
                  <dt>{t("ai.risks")}</dt>
                  <dd>{details.risks}</dd>
                </div>
                <div>
                  <dt>{t("hr.askAbout")}</dt>
                  <dd>{details.askAbout}</dd>
                </div>
              </dl>
            )}
          </section>
        )}

        <div className={styles.tabs} role="tablist">
          {tabs
            .filter((x) => x.show)
            .map((x) => (
              <button
                key={x.id}
                type="button"
                role="tab"
                aria-selected={tab === x.id}
                className={`${styles.tab} ${tab === x.id ? styles.tabOn : ""}`}
                onClick={() => setTab(x.id)}
              >
                {x.label}
              </button>
            ))}
        </div>

        {tab === "answers" && (
          <div className={styles.answers} role="tabpanel">
            {answers.map((a) => (
              <article key={a.questionIndex} className={styles.answer}>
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
                  <p
                    className={a.transcript ? styles.transcript : styles.muted}
                  >
                    {a.transcript ?? t("interview.noTranscript")}
                  </p>
                </div>
              </article>
            ))}
          </div>
        )}

        {tab === "profile" && (
          <div className={styles.profile} role="tabpanel">
            <div className={styles.introRow}>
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
              <dl className={styles.facts}>
                <div>
                  <dt>{t("hr.facts.experience")}</dt>
                  <dd>{t("hr.experience", { count: user.experience })}</dd>
                </div>
                <div>
                  <dt>{t("hr.facts.availability")}</dt>
                  <dd>{t(`availability.${user.availability}`)}</dd>
                </div>
                {user.location && (
                  <div>
                    <dt>{t("hr.facts.location")}</dt>
                    <dd>{user.location}</dd>
                  </div>
                )}
              </dl>
            </div>
            {user.skills.length > 0 && (
              <div className={styles.skills}>
                {user.skills.map((s) => (
                  <span key={s}>{s}</span>
                ))}
              </div>
            )}
            {user.bio && <p className={styles.text}>{user.bio}</p>}
          </div>
        )}

        {tab === "resume" && (
          <div className={styles.resume} role="tabpanel">
            {user.resumeUrl ? (
              <PdfView
                key={user.resumeUrl}
                url={user.resumeUrl}
                fallback={resumeText}
              />
            ) : (
              resumeText
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
