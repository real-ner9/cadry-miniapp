import { BookmarkSimple } from "@phosphor-icons/react";
import { useTranslation } from "react-i18next";
import type { ShortlistStage } from "@cadry/types";
import { useShortlistMutations } from "@/hooks/useShortlist";
import styles from "./ShortlistButton.module.scss";

interface ShortlistButtonProps {
  candidateId: string;
  stage: ShortlistStage | null | undefined;
  /** "icon" — compact bookmark (lists); "full" — labeled button (profile) */
  variant?: "icon" | "full";
  className?: string;
}

export function ShortlistButton({ candidateId, stage, variant = "icon", className }: ShortlistButtonProps) {
  const { t } = useTranslation();
  const { toggle, pending } = useShortlistMutations();
  const saved = !!stage;

  const handleClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!pending) toggle(candidateId, stage);
  };

  if (variant === "full") {
    return (
      <button
        type="button"
        className={[styles.full, saved ? styles.fullSaved : "", className].filter(Boolean).join(" ")}
        onClick={handleClick}
        disabled={pending}
      >
        <BookmarkSimple size={18} weight={saved ? "fill" : "regular"} />
        {saved ? t(`shortlist.stages.${stage}`) : t("shortlist.add")}
      </button>
    );
  }

  return (
    <button
      type="button"
      className={[styles.icon, saved ? styles.iconSaved : "", className].filter(Boolean).join(" ")}
      onClick={handleClick}
      disabled={pending}
      aria-label={saved ? t("shortlist.remove") : t("shortlist.add")}
      title={saved ? t(`shortlist.stages.${stage}`) : t("shortlist.add")}
    >
      <BookmarkSimple size={22} weight={saved ? "fill" : "regular"} />
    </button>
  );
}
