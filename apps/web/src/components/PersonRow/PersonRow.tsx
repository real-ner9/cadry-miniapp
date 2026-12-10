import { useState, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { LockSimple, Sparkle } from "@phosphor-icons/react";
import type { MatchDetails, ShortlistStage } from "@cadry/types";
import { Avatar } from "@/components/Avatar/Avatar";
import { ScoreBadge } from "@/components/ScoreBadge/ScoreBadge";
import { ShortlistButton } from "@/components/ShortlistButton/ShortlistButton";
import { useAuthStore } from "@/stores/authStore";
import { useOpenPlans } from "@/hooks/useOpenPlans";
import styles from "./PersonRow.module.scss";

interface PersonRowProps {
  user: {
    id: string;
    tgUsername: string | null;
    name: string | null;
    title: string;
    thumbnailUrl: string | null;
    videoNoteThumbUrl?: string | null;
    location: string;
    skills?: string[];
    shortlist?: { stage: ShortlistStage } | null;
  };
  onClick?: () => void;

  // AI mode extras
  score?: number;
  matchReason?: string;
  expandable?: boolean;
  initialExpanded?: boolean;
  onExpandChange?: (expanded: boolean) => void;
  fullUser?: {
    bio: string;
    experience: number;
    availability: string;
    resumeText: string | null;
  };
  /** Hide the bookmark (e.g. inside the shortlist page itself) */
  hideShortlist?: boolean;
  /** Risks / what to ask, on plans with detailed reasons */
  details?: MatchDetails;
  /** Where the "AI analysis" button leads; when it is locked the button opens the plans instead */
  analysisLink?: string;
  analysisLocked?: boolean;
  /** One-line note under the title in non-expandable rows (e.g. applicant's AI reason) */
  note?: string;
  /** Small chip under the title, e.g. "3 answers" on applicants who answered the vacancy's questions */
  badge?: string;
}

export function PersonRow({
  user,
  onClick,
  score,
  matchReason,
  expandable = false,
  initialExpanded = false,
  onExpandChange,
  fullUser,
  hideShortlist = false,
  details,
  analysisLink,
  analysisLocked = false,
  note,
  badge,
}: PersonRowProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const openPlans = useOpenPlans();
  const viewerId = useAuthStore((s) => s.user?.id);
  const [isExpanded, setIsExpanded] = useState(initialExpanded);
  // Skip entry animation only on first mount when restored from session.
  const skipNextAnimation = useRef(initialExpanded);

  const displayName = user.name || user.tgUsername || t("common.unknown");

  const handleClick = () => {
    if (expandable) {
      const next = !isExpanded;
      setIsExpanded(next);
      onExpandChange?.(next);
    } else if (onClick) {
      onClick();
    }
  };

  const handleViewProfile = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    onClick?.();
  };

  // In an expandable row a tap opens the details; the face and the name are the way to the profile
  const profileLink = expandable && onClick ? { onClick: handleViewProfile, role: "link", tabIndex: 0 } : {};

  const topSkills = user.skills?.slice(0, 5) ?? [];
  const resumePreview = fullUser?.resumeText
    ? fullUser.resumeText.slice(0, 200) + (fullUser.resumeText.length > 200 ? "..." : "")
    : null;
  const showShortlist = !hideShortlist && viewerId && viewerId !== user.id;

  return (
    <div
      className={`${styles.personRow} ${expandable ? styles.expandable : ""} ${isExpanded ? styles.expanded : ""}`}
      data-user-id={user.id}
      onClick={handleClick}
    >
      <div className={styles.mainContent}>
        <div className={`${styles.avatar} ${expandable ? styles.link : ""}`} {...profileLink} aria-label={expandable ? displayName : undefined}>
          <Avatar src={user.thumbnailUrl ?? user.videoNoteThumbUrl} name={displayName} size="lg" />
        </div>

        <div className={styles.info}>
          <div className={styles.titleRow}>
            <span className={`${styles.username} ${expandable ? styles.link : ""}`} {...profileLink}>
              {displayName}
            </span>
            {user.title && (
              <>
                <span className={styles.separator}>·</span>
                <span className={styles.title}>{user.title}</span>
              </>
            )}
            {score !== undefined && (
              <div className={styles.scoreBadge}>
                <ScoreBadge score={score} />
              </div>
            )}
          </div>

          {expandable && topSkills.length > 0 && (
            <div className={styles.skills}>
              {topSkills.map((skill) => (
                <span key={skill} className={styles.skillChip}>
                  {skill}
                </span>
              ))}
            </div>
          )}
          {!expandable && note && <span className={styles.note}>{note}</span>}
          {!expandable && !note && user.location && <span className={styles.locationInline}>{user.location}</span>}
          {badge && <span className={styles.badge}>{badge}</span>}
        </div>

        <div className={styles.side}>
          {showShortlist && <ShortlistButton candidateId={user.id} stage={user.shortlist?.stage} />}

          {expandable && (
            <motion.div
            className={styles.chevron}
            animate={{ rotate: isExpanded ? 180 : 0 }}
            transition={{ duration: 0.2 }}
          >
            <svg width="20" height="20" viewBox="0 0 20 20" fill="none">
              <path d="M5 7.5L10 12.5L15 7.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            </motion.div>
          )}
        </div>
      </div>

      <AnimatePresence>
        {isExpanded && expandable && fullUser && (
          <motion.div
            className={styles.expandedContent}
            initial={(() => {
              const skip = skipNextAnimation.current;
              skipNextAnimation.current = false;
              return skip ? { height: "auto", opacity: 1 } : { height: 0, opacity: 0 };
            })()}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: "easeInOut" }}
          >
            <div className={styles.expandedInner}>
              {matchReason && (
                <div className={styles.matchReason}>
                  <strong>{t("person.match")}:</strong> {matchReason}
                </div>
              )}

              {details?.risks && (
                <div className={styles.matchReason}>
                  <strong className={styles.risk}>{t("ai.risks")}:</strong> {details.risks}
                </div>
              )}
              {details?.askAbout && (
                <div className={styles.matchReason}>
                  <strong>{t("ai.askAbout")}:</strong> {details.askAbout}
                </div>
              )}

              {fullUser.bio && (
                <div className={styles.bio}>
                  <strong>{t("person.bio")}:</strong> {fullUser.bio}
                </div>
              )}

              <div className={styles.metadata}>
                <span>
                  <strong>{t("person.experience")}:</strong> {t("common.yearsCount", { count: fullUser.experience })}
                </span>
                <span className={styles.separator}>·</span>
                <span>
                  <strong>{t("person.location")}:</strong> {user.location || "—"}
                </span>
                <span className={styles.separator}>·</span>
                <span>
                  <strong>{t("person.availability")}:</strong> {t(`availability.${fullUser.availability}`, fullUser.availability)}
                </span>
              </div>

              {resumePreview && (
                <div className={styles.resumePreview}>
                  <strong>{t("person.resume")}:</strong> {resumePreview}
                </div>
              )}

              <div className={styles.expandedActions}>
                <button className={styles.viewProfileBtn} onClick={handleViewProfile}>
                  {t("common.viewProfile")}
                </button>
                {(analysisLink || analysisLocked) && (
                  <button
                    className={styles.analyzeBtn}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (analysisLink && !analysisLocked) navigate(analysisLink);
                      else openPlans();
                    }}
                  >
                    {analysisLocked ? <LockSimple size={14} weight="bold" /> : <Sparkle size={14} weight="fill" />}
                    {t("ai.analyze")}
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
