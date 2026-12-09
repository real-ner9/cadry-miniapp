import { useTranslation } from "react-i18next";
import { Check, MapPin, Users } from "@phosphor-icons/react";
import type { Vacancy, VacancyAuthor } from "@cadry/types";
import { Avatar } from "@/components/Avatar/Avatar";
import { VacancyActions } from "@/components/VacancyActions/VacancyActions";
import styles from "./VacancyCard.module.scss";

interface VacancyCardProps {
  vacancy: Vacancy;
  author?: VacancyAuthor;
  onClick?: () => void;
  showActions?: boolean;
  /** The viewer's skills this vacancy names, shown as a reason it fits. */
  matched?: string[];
}

export function VacancyCard({ vacancy, author, onClick, showActions, matched }: VacancyCardProps) {
  const { t } = useTranslation();

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (onClick && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      onClick();
    }
  };

  const authorName = author ? author.name || author.tgUsername || t("jobs.anonymous") : "";

  return (
    <div
      className={`${styles.card} ${onClick ? styles.clickable : ""}`}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={handleKeyDown}
    >
      {author && (
        <div className={styles.authorRow}>
          <Avatar src={author.thumbnailUrl ?? author.videoNoteThumbUrl} name={authorName} size="md" className={styles.authorAvatar} />
          <div className={styles.authorInfo}>
            <span className={styles.authorName}>{authorName}</span>
            {author.title && <span className={styles.authorTitle}>{author.title}</span>}
          </div>
        </div>
      )}
      <div className={styles.header}>
        <h3 className={styles.title}>{vacancy.title}</h3>
        <span className={`${styles.badge} ${styles[vacancy.type]}`}>{t(`jobs.${vacancy.type}`)}</span>
      </div>
      <p className={onClick ? styles.descriptionClamped : styles.description}>{vacancy.description}</p>
      {matched && matched.length > 0 && (
        <div className={styles.matched}>
          {matched.slice(0, 4).map((skill) => (
            <span key={skill} className={styles.matchedSkill}>
              <Check size={12} weight="bold" />
              {skill}
            </span>
          ))}
        </div>
      )}
      <div className={styles.meta}>
        {vacancy.location && (
          <span className={styles.location}>
            <MapPin size={14} />
            {vacancy.location}
          </span>
        )}
        {vacancy.applicationCount > 0 && (
          <span className={styles.applicants}>
            <Users size={14} />
            {t("jobs.applicantsCount", { count: vacancy.applicationCount })}
          </span>
        )}
      </div>
      {showActions && (
        <VacancyActions
          vacancyId={vacancy.id}
          vacancyUserId={vacancy.userId}
          applicationCount={vacancy.applicationCount}
          questionCount={vacancy.questions?.length ?? 0}
        />
      )}
    </div>
  );
}
