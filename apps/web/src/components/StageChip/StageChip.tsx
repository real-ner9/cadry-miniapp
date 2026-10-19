import { useTranslation } from "react-i18next";
import type { ShortlistStage } from "@cadry/types";
import styles from "./StageChip.module.scss";

export function StageChip({ stage, className }: { stage: ShortlistStage; className?: string }) {
  const { t } = useTranslation();
  return (
    <span className={[styles.chip, styles[stage], className].filter(Boolean).join(" ")}>
      {t(`shortlist.stages.${stage}`)}
    </span>
  );
}
