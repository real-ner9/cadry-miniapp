import { useTranslation } from "react-i18next";
import type { VacancyCurrency, VacancyFormat, VacancyGrade } from "@cadry/types";
import { salaryText } from "@/lib/salary";
import styles from "./VacancyFacts.module.scss";

interface VacancyFactsProps {
  vacancy: {
    salaryFrom?: number | null;
    salaryTo?: number | null;
    currency?: VacancyCurrency | "" | null;
    format?: VacancyFormat | "" | null;
    grade?: VacancyGrade | "" | null;
    skills?: string[];
  };
  /** How many skills to show; the rest fold into "+N" */
  maxSkills?: number;
}

/** What a vacancy states in short: pay, work format, level and stack. Renders nothing when it states none. */
export function VacancyFacts({ vacancy, maxSkills = 4 }: VacancyFactsProps) {
  const { t } = useTranslation();
  const salary = salaryText(vacancy, t);
  const skills = vacancy.skills ?? [];
  if (!salary && !vacancy.format && !vacancy.grade && skills.length === 0) return null;
  const hidden = skills.length - maxSkills;

  return (
    <div className={styles.facts}>
      {salary && <span className={styles.salary}>{salary}</span>}
      {(vacancy.format || vacancy.grade || skills.length > 0) && (
        <div className={styles.chips}>
          {vacancy.format && <span className={`${styles.chip} ${styles.chipStrong}`}>{t(`jobs.format.${vacancy.format}`)}</span>}
          {vacancy.grade && <span className={`${styles.chip} ${styles.chipStrong}`}>{t(`jobs.grade.${vacancy.grade}`)}</span>}
          {skills.slice(0, maxSkills).map((s) => (
            <span key={s} className={styles.chip}>
              {s}
            </span>
          ))}
          {hidden > 0 && <span className={styles.more}>+{hidden}</span>}
        </div>
      )}
    </div>
  );
}
