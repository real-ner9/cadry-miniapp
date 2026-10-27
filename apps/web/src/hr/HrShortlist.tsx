import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import type { ShortlistEntry, ShortlistStage } from "@cadry/types";
import { SHORTLIST_STAGES } from "@cadry/types";
import { Avatar } from "@/components/Avatar/Avatar";
import { useShortlist, useShortlistMutations } from "@/hooks/useShortlist";
import { queryKeys } from "@/lib/queryKeys";
import { CandidatePanel } from "./CandidatePanel";
import { HrTopbar, stageClass } from "./parts";
import styles from "./Hr.module.scss";

/**
 * Saved candidates as a board, one column per hiring stage. Cards drag between
 * columns; a click opens the candidate in a drawer over the board.
 */
export function HrShortlist() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { data: entries, isLoading } = useShortlist();
  const { upsert } = useShortlistMutations();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<ShortlistStage | null>(null);

  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId]);

  const move = (candidateId: string, stage: ShortlistStage) => {
    const entry = entries?.find((e) => e.candidateId === candidateId);
    if (!entry || entry.stage === stage) return;
    // Move the card right away; the refetch after the save confirms it
    qc.setQueryData<ShortlistEntry[]>(queryKeys.shortlist.all, (prev) =>
      prev?.map((e) => (e.candidateId === candidateId ? { ...e, stage } : e)),
    );
    upsert.mutate({ candidateId, stage });
  };

  return (
    <div className={styles.page}>
      <HrTopbar
        title={t("hr.nav.shortlist")}
        subtitle={entries && entries.length > 0 ? t("hr.boardHint") : undefined}
      />

      {isLoading ? null : !entries || entries.length === 0 ? (
        <div className={styles.scrollBody}>
          <div className={styles.empty}>
            <p>{t("shortlist.empty")}</p>
            <p className={styles.muted}>{t("hr.shortlistHint")}</p>
          </div>
        </div>
      ) : (
        <div className={styles.board}>
          {SHORTLIST_STAGES.map((stage) => {
            const column = entries.filter((e) => e.stage === stage);
            return (
              <section
                key={stage}
                className={`${styles.column} ${dragOver === stage ? styles.columnOver : ""}`}
                aria-label={t(`shortlist.stages.${stage}`)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(stage);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node))
                    setDragOver(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(null);
                  move(e.dataTransfer.getData("text/plain"), stage);
                }}
              >
                <h2 className={styles.columnTitle}>
                  <span
                    className={`${styles.dot} ${styles[stageClass(stage)]}`}
                  />
                  {t(`shortlist.stages.${stage}`)}
                  <span className={styles.columnCount}>{column.length}</span>
                </h2>
                <div className={styles.columnBody}>
                  {column.length === 0 && (
                    <p className={styles.columnEmpty}>{t("hr.dropHere")}</p>
                  )}
                  {column.map((e) => {
                    const name =
                      e.user.name || e.user.tgUsername || t("common.unknown");
                    return (
                      <button
                        key={e.candidateId}
                        type="button"
                        draggable
                        onDragStart={(ev) => {
                          ev.dataTransfer.setData("text/plain", e.candidateId);
                          ev.dataTransfer.effectAllowed = "move";
                        }}
                        className={`${styles.boardCard} ${e.candidateId === selectedId ? styles.rowActive : ""}`}
                        onClick={() => setSelectedId(e.candidateId)}
                        aria-pressed={e.candidateId === selectedId}
                      >
                        <Avatar
                          src={e.user.thumbnailUrl ?? e.user.videoNoteThumbUrl}
                          name={name}
                          className={styles.rowAvatar}
                        />
                        <span className={styles.rowMain}>
                          <span className={styles.rowName}>{name}</span>
                          <span className={styles.rowTitle}>
                            {e.user.title}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {selectedId && (
        <div className={styles.drawerLayer}>
          <button
            type="button"
            className={styles.drawerBackdrop}
            aria-label={t("common.close")}
            tabIndex={-1}
            onClick={() => setSelectedId(null)}
          />
          <div className={styles.drawer}>
            <CandidatePanel
              key={selectedId}
              userId={selectedId}
              onClose={() => setSelectedId(null)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
