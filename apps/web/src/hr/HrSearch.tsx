import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MagnifyingGlass } from "@phosphor-icons/react";
import type { Vacancy } from "@cadry/types";
import { AiThinking } from "@/components/AiThinking/AiThinking";
import { Avatar } from "@/components/Avatar/Avatar";
import { StageChip } from "@/components/StageChip/StageChip";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useSearch } from "@/hooks/useSearch";
import { queryKeys } from "@/lib/queryKeys";
import { useAuthStore } from "@/stores/authStore";
import { CandidatePanel } from "./CandidatePanel";
import styles from "./Hr.module.scss";

/** AI candidate search: a free-text request or one of the employer's vacancies */
export function HrSearch() {
  const { t } = useTranslation();
  const userId = useAuthStore((s) => s.user!.id);
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [vacancyId, setVacancyId] = useState("");
  const [nonce, setNonce] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { data: vacancies } = useApiQuery<Vacancy[]>(
    [...queryKeys.vacancies.all, "mine", userId],
    `/vacancies?userId=${userId}`,
  );
  const { results, loading, aiLimitReached, ranking } = useSearch(query, {
    vacancyId: vacancyId || null,
    nonce,
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() && !vacancyId) return;
    setQuery(draft.trim());
    setSelectedId(null);
    setNonce((n) => n + 1);
  };

  const selected = results.find((r) => r.userId === selectedId) ?? null;

  return (
    <div className={styles.page}>
      <header className={styles.pageHead}>
        <h1>{t("hr.nav.search")}</h1>
      </header>

      <form className={styles.searchForm} onSubmit={submit}>
        <textarea
          className={styles.searchInput}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={t("hr.searchPlaceholder")}
          rows={2}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              submit(e);
            }
          }}
        />
        <div className={styles.searchControls}>
          <select
            value={vacancyId}
            onChange={(e) => setVacancyId(e.target.value)}
            aria-label={t("hr.forVacancy")}
          >
            <option value="">{t("hr.anyVacancy")}</option>
            {vacancies?.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title}
              </option>
            ))}
          </select>
          <button type="submit" className={styles.primaryButton}>
            <MagnifyingGlass size={16} weight="bold" /> {t("hr.find")}
          </button>
        </div>
      </form>

      {aiLimitReached && <p className={styles.notice}>{t("upgrade.searchLimit")}</p>}

      {loading ? (
        <AiThinking title={t("ai.thinking")} hint={t("ai.thinkingHint")} />
      ) : (
        <div className={`${styles.split} ${selected ? styles.splitOpen : ""}`}>
          <section className={styles.listPane}>
            {nonce > 0 && results.length === 0 ? (
              <div className={styles.empty}>
                <p>{t("hr.noResults")}</p>
              </div>
            ) : (
              <ul className={styles.rows}>
                {results.map((r) => {
                  const name =
                    r.user.name || r.user.tgUsername || t("common.unknown");
                  return (
                    <li key={r.userId}>
                      <button
                        type="button"
                        className={`${styles.row} ${r.userId === selectedId ? styles.rowActive : ""}`}
                        onClick={() => setSelectedId(r.userId)}
                        aria-pressed={r.userId === selectedId}
                      >
                        <Avatar
                          src={r.user.thumbnailUrl ?? r.user.videoNoteThumbUrl}
                          name={name}
                          size="sm"
                        />
                        <span className={styles.rowMain}>
                          <span className={styles.rowName}>{name}</span>
                          <span className={styles.rowSub}>
                            {r.matchReason || r.user.title}
                          </span>
                        </span>
                        <span className={styles.rowSide}>
                          <span className={styles.score}>{r.score}%</span>
                          {r.user.shortlist && (
                            <StageChip stage={r.user.shortlist.stage} />
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {ranking === "keyword" && results.length > 0 && (
              <p className={styles.muted}>{t("hr.keywordRanking")}</p>
            )}
          </section>

          {selected && (
            <CandidatePanel
              key={selected.userId}
              userId={selected.userId}
              score={selected.score}
              reason={selected.matchReason}
              details={selected.details}
              onClose={() => setSelectedId(null)}
            />
          )}
        </div>
      )}
    </div>
  );
}
