import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { LockSimple } from "@phosphor-icons/react";
import type { Plan } from "@cadry/types";
import { usePlansPath } from "@/hooks/usePlansPath";
import styles from "./UpgradeCard.module.scss";

interface UpgradeCardProps {
  /** Lowest plan that unlocks the thing */
  plan: Exclude<Plan, "free">;
  /** What the user gets, shown under the title */
  text?: string;
  /** Override the "Available on X" title, e.g. for a reached limit */
  title?: string;
}

/** Inline lock: names the plan that unlocks a feature and links to /plans. */
export function UpgradeCard({ plan, text, title }: UpgradeCardProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const plansPath = usePlansPath();
  const planName = t(`plans.tiers.${plan}.name`);

  return (
    <div className={`${styles.card} ${styles[plan]}`}>
      <LockSimple size={20} weight="bold" className={styles.icon} />
      <div className={styles.body}>
        <span className={styles.title}>
          {title ?? t("upgrade.title", { plan: planName })}
        </span>
        {text && <span className={styles.text}>{text}</span>}
      </div>
      <button
        type="button"
        className={styles.cta}
        onClick={() => navigate(plansPath)}
      >
        {t("upgrade.cta")}
      </button>
    </div>
  );
}
