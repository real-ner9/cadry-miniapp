import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookmarkSimple, CheckSquare, LockSimple, PaperPlaneTilt, Scales, Square } from "@phosphor-icons/react";
import type { ShortlistEntry } from "@cadry/types";

import { Avatar } from "@/components/Avatar/Avatar";
import { useHeader } from "@/hooks/useHeader";
import { usePlan } from "@/hooks/useBilling";
import { useShortlist, useShortlistMutations } from "@/hooks/useShortlist";
import { useWriteTo } from "@/hooks/useWriteTo";
import styles from "./Shortlist.module.scss";

const COMPARE_MAX = 4;

/** Saved candidates: a plain list. Open the profile, write in Telegram, or take the bookmark off. */
export function Shortlist() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: entries, isLoading } = useShortlist();
  const { has } = usePlan();
  const { write, sheet } = useWriteTo();
  // null = normal list; a Set = picking candidates to compare
  const [picked, setPicked] = useState<Set<string> | null>(null);

  const canCompare = (entries?.length ?? 0) >= 2;
  const allowed = has("compare");
  const togglePick = (id: string) =>
    setPicked((prev) => {
      if (!prev) return prev;
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < COMPARE_MAX) next.add(id);
      return next;
    });

  useHeader(
    {
      title: t("shortlist.title"),
      right:
        canCompare && !picked ? (
          <button type="button" className={styles.headerBtn} onClick={() => (allowed ? setPicked(new Set()) : navigate("/plans"))}>
            {allowed ? <Scales size={18} /> : <LockSimple size={16} />}
            {t("compare.start")}
          </button>
        ) : undefined,
    },
    [t, canCompare, allowed, !!picked],
  );

  return (
    <div className={styles.page}>
      {picked && (
        <div className={styles.compareBar}>
          <span className={styles.compareHint}>{t("compare.pick")}</span>
          <button type="button" className={styles.compareBtn} onClick={() => setPicked(null)}>
            {t("compare.cancel")}
          </button>
          <button
            type="button"
            className={`${styles.compareBtn} ${styles.compareRun}`}
            disabled={picked.size < 2}
            onClick={() => navigate(`/compare?ids=${[...picked].join(",")}`)}
          >
            {t("compare.run", { count: picked.size })}
          </button>
        </div>
      )}

      {isLoading ? (
        <div className={styles.list}>
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className={styles.skeletonRow} />
          ))}
        </div>
      ) : !entries?.length ? (
        <div className={styles.empty}>
          <BookmarkSimple size={48} />
          <h3>{t("shortlist.empty")}</h3>
          <p>{t("shortlist.emptyHint")}</p>
        </div>
      ) : (
        <div className={styles.list}>
          {entries.map((entry) => (
            <ShortlistRow
              key={entry.candidateId}
              entry={entry}
              picking={!!picked}
              picked={!!picked?.has(entry.candidateId)}
              onPick={() => togglePick(entry.candidateId)}
              onWrite={write}
            />
          ))}
        </div>
      )}
      {sheet}
    </div>
  );
}

function ShortlistRow({
  entry,
  picking,
  picked,
  onPick,
  onWrite,
}: {
  entry: ShortlistEntry;
  picking: boolean;
  picked: boolean;
  onPick: () => void;
  onWrite: (username: string) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { remove } = useShortlistMutations();
  const { user } = entry;
  const displayName = user.name || user.tgUsername || t("common.unknown");

  return (
    <div className={styles.row}>
      <button
        type="button"
        className={styles.person}
        onClick={() => (picking ? onPick() : navigate(`/user/${user.id}`))}
        aria-pressed={picking ? picked : undefined}
      >
        {picking &&
          (picked ? (
            <CheckSquare size={22} weight="fill" className={styles.pickOn} />
          ) : (
            <Square size={22} className={styles.pickOff} />
          ))}
        <Avatar src={user.thumbnailUrl ?? user.videoNoteThumbUrl} name={displayName} size="lg" />
        <div className={styles.info}>
          <span className={styles.name}>{displayName}</span>
          <span className={styles.title}>{user.title}</span>
        </div>
      </button>

      {!picking && (
        <div className={styles.controls}>
          <button
            type="button"
            className={styles.iconBtn}
            disabled={!user.tgUsername}
            onClick={() => user.tgUsername && onWrite(user.tgUsername)}
            aria-label={t("shortlist.write")}
          >
            <PaperPlaneTilt size={20} />
          </button>
          <button
            type="button"
            className={`${styles.iconBtn} ${styles.saved}`}
            onClick={() => remove.mutate(entry.candidateId)}
            aria-label={t("shortlist.remove")}
          >
            <BookmarkSimple size={20} weight="fill" />
          </button>
        </div>
      )}
    </div>
  );
}
