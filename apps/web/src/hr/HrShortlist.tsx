import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SHORTLIST_STAGES } from "@cadry/types";
import { Avatar } from "@/components/Avatar/Avatar";
import { useShortlist } from "@/hooks/useShortlist";
import { CandidatePanel } from "./CandidatePanel";
import styles from "./Hr.module.scss";

/** Saved candidates as a board, one column per hiring stage */
export function HrShortlist() {
  const { t } = useTranslation();
  const { data: entries, isLoading } = useShortlist();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  return (
    <div className={styles.page}>
      <header className={styles.pageHead}>
        <h1>{t("hr.nav.shortlist")}</h1>
      </header>

      {isLoading ? null : !entries || entries.length === 0 ? (
        <div className={styles.empty}>
          <p>{t("shortlist.empty")}</p>
          <p className={styles.muted}>{t("hr.shortlistHint")}</p>
        </div>
      ) : (
        <div
          className={`${styles.split} ${selectedId ? styles.splitOpen : ""}`}
        >
          <div className={styles.board}>
            {SHORTLIST_STAGES.map((stage) => {
              const column = entries.filter((e) => e.stage === stage);
              return (
                <section
                  key={stage}
                  className={styles.column}
                  aria-label={t(`shortlist.stages.${stage}`)}
                >
                  <h2 className={styles.columnTitle}>
                    {t(`shortlist.stages.${stage}`)}{" "}
                    <span>{column.length}</span>
                  </h2>
                  {column.map((e) => {
                    const name =
                      e.user.name || e.user.tgUsername || t("common.unknown");
                    return (
                      <button
                        key={e.candidateId}
                        type="button"
                        className={`${styles.boardCard} ${e.candidateId === selectedId ? styles.rowActive : ""}`}
                        onClick={() => setSelectedId(e.candidateId)}
                        aria-pressed={e.candidateId === selectedId}
                      >
                        <Avatar
                          src={e.user.thumbnailUrl ?? e.user.videoNoteThumbUrl}
                          name={name}
                          size="sm"
                        />
                        <span className={styles.rowMain}>
                          <span className={styles.rowName}>{name}</span>
                          <span className={styles.rowSub}>{e.user.title}</span>
                        </span>
                      </button>
                    );
                  })}
                </section>
              );
            })}
          </div>
          {selectedId && (
            <CandidatePanel
              key={selectedId}
              userId={selectedId}
              onClose={() => setSelectedId(null)}
            />
          )}
        </div>
      )}
    </div>
  );
}
