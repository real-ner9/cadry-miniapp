import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookmarkSimple, CaretDown, CheckSquare, LockSimple, Scales, Square, X } from "@phosphor-icons/react";
import type { ShortlistEntry, ShortlistStage } from "@cadry/types";
import { SHORTLIST_STAGES } from "@cadry/types";

import { Avatar } from "@/components/Avatar/Avatar";
import { FilterChips, type FilterChipItem } from "@/components/FilterChips/FilterChips";
import { useHeader } from "@/hooks/useHeader";
import { usePlan } from "@/hooks/useBilling";
import { useShortlist, useShortlistMutations } from "@/hooks/useShortlist";
import styles from "./Shortlist.module.scss";

const COMPARE_MAX = 4;

export function Shortlist() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [stage, setStage] = useState<string | null>(null);
  const { data: entries, isLoading } = useShortlist();
  const { has } = usePlan();
  // null = normal list; a Set = picking candidates to compare
  const [picked, setPicked] = useState<Set<string> | null>(null);

  const startCompare = () => (has("compare") ? setPicked(new Set()) : navigate("/plans"));
  const togglePick = (id: string) =>
    setPicked((prev) => {
      if (!prev) return prev;
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < COMPARE_MAX) next.add(id);
      return next;
    });

  useHeader({ title: t("shortlist.title") }, [t]);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of entries ?? []) map.set(e.stage, (map.get(e.stage) ?? 0) + 1);
    return map;
  }, [entries]);

  const filters: FilterChipItem[] = [
    { id: null, label: t("common.all"), badge: entries?.length },
    ...SHORTLIST_STAGES.map((s) => ({ id: s, label: t(`shortlist.stages.${s}`), badge: counts.get(s) })),
  ];

  const visible = (entries ?? []).filter((e) => !stage || e.stage === stage);

  return (
    <div className={styles.page}>
      <div className={styles.filters}>
        <FilterChips items={filters} activeId={stage} onSelect={setStage} />
      </div>

      {(entries?.length ?? 0) >= 2 && (
        <div className={styles.compareBar}>
          {picked ? (
            <>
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
            </>
          ) : (
            <button type="button" className={styles.compareBtn} onClick={startCompare}>
              {has("compare") ? <Scales size={16} /> : <LockSimple size={16} />}
              {t("compare.start")}
            </button>
          )}
        </div>
      )}

      {isLoading ? (
        <div className={styles.list}>
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className={styles.skeletonRow} />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className={styles.empty}>
          <BookmarkSimple size={48} />
          <h3>{t("shortlist.empty")}</h3>
          <p>{t("shortlist.emptyHint")}</p>
        </div>
      ) : (
        <div className={styles.list}>
          {visible.map((entry) => (
            <ShortlistRow
              key={entry.candidateId}
              entry={entry}
              picking={!!picked}
              picked={!!picked?.has(entry.candidateId)}
              onPick={() => togglePick(entry.candidateId)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function ShortlistRow({
  entry,
  picking,
  picked,
  onPick,
}: {
  entry: ShortlistEntry;
  picking: boolean;
  picked: boolean;
  onPick: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { upsert, remove } = useShortlistMutations();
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
          {entry.note && <span className={styles.note}>{entry.note}</span>}
        </div>
      </button>

      {!picking && (
        <div className={styles.controls}>
          {/* The chip is drawn by us; the native select lies invisible on top and opens the system picker. */}
          <label className={`${styles.stage} ${styles[entry.stage]}`}>
            <span className={styles.stageDot} aria-hidden="true" />
            <span className={styles.stageLabel}>{t(`shortlist.stages.${entry.stage}`)}</span>
            <CaretDown size={12} weight="bold" aria-hidden="true" />
            <select
              className={styles.stageSelect}
              value={entry.stage}
              onChange={(e) => upsert.mutate({ candidateId: entry.candidateId, stage: e.target.value as ShortlistStage })}
              aria-label={t("shortlist.stage")}
            >
              {SHORTLIST_STAGES.map((s) => (
                <option key={s} value={s}>
                  {t(`shortlist.stages.${s}`)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className={styles.removeBtn}
            onClick={() => remove.mutate(entry.candidateId)}
            aria-label={t("shortlist.remove")}
          >
            <X size={16} weight="bold" />
          </button>
        </div>
      )}
    </div>
  );
}
