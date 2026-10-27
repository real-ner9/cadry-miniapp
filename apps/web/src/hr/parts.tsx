import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CaretLeft, CursorClick, VideoCamera } from "@phosphor-icons/react";
import type { ShortlistStage } from "@cadry/types";
import { Avatar } from "@/components/Avatar/Avatar";
import { StageChip } from "@/components/StageChip/StageChip";
import styles from "./Hr.module.scss";

/** The fixed bar at the top of every workspace page */
export function HrTopbar({
  title,
  subtitle,
  back,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: { to: string; label: string };
  actions?: ReactNode;
}) {
  return (
    <header className={styles.topbar}>
      <div className={styles.topbarTitle}>
        {back && (
          <Link to={back.to} className={styles.back}>
            <CaretLeft size={14} weight="bold" /> {back.label}
          </Link>
        )}
        <h1>{title}</h1>
        {subtitle && <p className={styles.topbarSub}>{subtitle}</p>}
      </div>
      {actions && <div className={styles.topbarActions}>{actions}</div>}
    </header>
  );
}

/** Match score as a number and a short bar, coloured by strength */
export function ScoreMeter({ score }: { score: number }) {
  const tone =
    score >= 80 ? styles.high : score >= 60 ? styles.mid : styles.low;
  return (
    <span className={`${styles.meter} ${tone}`}>
      <span className={styles.meterValue}>{score}%</span>
      <span className={styles.meterBar} aria-hidden>
        <span style={{ width: `${Math.max(4, Math.min(100, score))}%` }} />
      </span>
    </span>
  );
}

interface CandidateRowProps {
  id: string;
  name: string;
  avatar: string | null | undefined;
  title?: string | null;
  reason?: string | null;
  score?: number;
  answers?: number;
  stage?: ShortlistStage | null;
  meta?: string;
  selected: boolean;
  onSelect: (id: string) => void;
}

/** One candidate in a list: fixed columns, so nothing moves when a panel opens */
export function CandidateRow({
  id,
  name,
  avatar,
  title,
  reason,
  score,
  answers = 0,
  stage,
  meta,
  selected,
  onSelect,
}: CandidateRowProps) {
  const { t } = useTranslation();
  return (
    <li>
      <button
        type="button"
        data-row-id={id}
        className={`${styles.row} ${selected ? styles.rowActive : ""}`}
        onClick={() => onSelect(id)}
        aria-pressed={selected}
      >
        <Avatar src={avatar} name={name} className={styles.rowAvatar} />
        <span className={styles.rowMain}>
          <span className={styles.rowHead}>
            <span className={styles.rowName}>{name}</span>
            {title && <span className={styles.rowTitle}>{title}</span>}
          </span>
          {reason && <span className={styles.rowReason}>{reason}</span>}
          <span className={styles.rowTags}>
            {stage && <StageChip stage={stage} />}
            {answers > 0 && (
              <span className={styles.tag}>
                <VideoCamera size={12} weight="fill" />
                {t("interview.answersBadge", { count: answers })}
              </span>
            )}
            {meta && <span className={styles.rowMeta}>{meta}</span>}
          </span>
        </span>
        <span className={styles.rowScore}>
          {score !== undefined && score > 0 && <ScoreMeter score={score} />}
        </span>
      </button>
    </li>
  );
}

/** What the detail column shows before anyone is picked */
export function PanelPlaceholder() {
  const { t } = useTranslation();
  return (
    <div className={styles.placeholder}>
      <CursorClick size={32} />
      <p>{t("hr.selectCandidate")}</p>
      <p className={styles.muted}>
        {t("hr.selectCandidateHint")} <kbd>↑</kbd> <kbd>↓</kbd>
      </p>
    </div>
  );
}

/** The class that sets --stage (the stage colour) for dots and buttons */
export function stageClass(stage: ShortlistStage) {
  return `stage${stage[0].toUpperCase()}${stage.slice(1)}`;
}
