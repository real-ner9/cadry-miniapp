import { useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookmarkSimple, PaperPlaneTilt } from "@phosphor-icons/react";
import type { ShortlistEntry } from "@cadry/types";

import { Avatar } from "@/components/Avatar/Avatar";
import { useHeader } from "@/hooks/useHeader";
import { useShortlist, useShortlistMutations } from "@/hooks/useShortlist";
import { useWriteTo } from "@/hooks/useWriteTo";
import styles from "./Shortlist.module.scss";

/** Saved candidates: a plain list. Open the profile, write in Telegram, or take the bookmark off. */
export function Shortlist() {
  const { t } = useTranslation();
  const { data: entries, isLoading } = useShortlist();
  const { write, sheet } = useWriteTo();

  useHeader({ title: t("shortlist.title") }, [t]);

  // Someone whose bookmark was taken off stays in the list until the page is
  // left, so a slip of the finger is undone by tapping the bookmark again
  const seen = useRef(new Map<string, ShortlistEntry>());
  for (const e of entries ?? []) seen.current.set(e.candidateId, e);
  const saved = new Set((entries ?? []).map((e) => e.candidateId));
  const rows = [...seen.current.values()];

  return (
    <div className={styles.page}>
      {isLoading ? (
        <div className={styles.list}>
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className={styles.skeletonRow} />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className={styles.empty}>
          <BookmarkSimple size={48} />
          <h3>{t("shortlist.empty")}</h3>
          <p>{t("shortlist.emptyHint")}</p>
        </div>
      ) : (
        <div className={styles.list}>
          {rows.map((entry) => (
            <ShortlistRow key={entry.candidateId} entry={entry} saved={saved.has(entry.candidateId)} onWrite={write} />
          ))}
        </div>
      )}
      {sheet}
    </div>
  );
}

function ShortlistRow({ entry, saved, onWrite }: { entry: ShortlistEntry; saved: boolean; onWrite: (username: string) => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { upsert, remove, pending } = useShortlistMutations();
  const { user } = entry;
  const displayName = user.name || user.tgUsername || t("common.unknown");

  return (
    <div className={`${styles.row} ${saved ? "" : styles.removed}`}>
      <button type="button" className={styles.person} onClick={() => navigate(`/user/${user.id}`)}>
        <Avatar src={user.thumbnailUrl ?? user.videoNoteThumbUrl} name={displayName} size="lg" />
        <div className={styles.info}>
          <span className={styles.name}>{displayName}</span>
          <span className={styles.title}>{user.title}</span>
        </div>
      </button>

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
          className={`${styles.iconBtn} ${saved ? styles.saved : ""}`}
          disabled={pending}
          onClick={() => (saved ? remove.mutate(entry.candidateId) : upsert.mutate({ candidateId: entry.candidateId, stage: "new" }))}
          aria-label={t(saved ? "shortlist.remove" : "shortlist.add")}
          aria-pressed={saved}
        >
          <BookmarkSimple size={20} weight={saved ? "fill" : "regular"} />
        </button>
      </div>
    </div>
  );
}
