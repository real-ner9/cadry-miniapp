import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { MagnifyingGlass, Sparkle } from "@phosphor-icons/react";
import { AiThinking } from "@/components/AiThinking/AiThinking";
import { useSearch } from "@/hooks/useSearch";
import { CandidatePanel } from "./CandidatePanel";
import { useListKeys, useMyVacancies } from "./hooks";
import { CandidateRow, HrTopbar, PanelPlaceholder } from "./parts";
import styles from "./Hr.module.scss";

const EXAMPLES = ["hr.example1", "hr.example2", "hr.example3"] as const;

/** AI candidate search: a free-text request or one of the employer's vacancies */
export function HrSearch() {
  const { t } = useTranslation();
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [vacancyId, setVacancyId] = useState("");
  const [nonce, setNonce] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { data: vacancies } = useMyVacancies();
  const { results, loading, aiLimitReached, ranking } = useSearch(query, {
    vacancyId: vacancyId || null,
    nonce,
  });

  const run = (text: string) => {
    if (!text.trim() && !vacancyId) return;
    setQuery(text.trim());
    setSelectedId(null);
    setNonce((n) => n + 1);
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    run(draft);
  };

  const ids = useMemo(() => results.map((r) => r.userId), [results]);
  useListKeys(ids, selectedId, setSelectedId);
  const selected = results.find((r) => r.userId === selectedId) ?? null;

  return (
    <div className={styles.page}>
      <HrTopbar title={t("hr.nav.search")} subtitle={t("hr.searchIntro")} />

      <div className={`${styles.split} ${selected ? styles.splitOpen : ""}`}>
        <section className={styles.listPane} aria-label={t("hr.results")}>
          <form className={styles.searchForm} onSubmit={submit}>
            <div className={styles.searchBox}>
              <MagnifyingGlass size={18} className={styles.searchIcon} />
              <textarea
                className={styles.searchInput}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={t("hr.searchPlaceholder")}
                rows={2}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    run(draft);
                  }
                }}
              />
            </div>
            <div className={styles.searchControls}>
              <select
                className={styles.select}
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
              <button
                type="submit"
                className={styles.primaryButton}
                disabled={loading || (!draft.trim() && !vacancyId)}
              >
                <Sparkle size={16} weight="fill" /> {t("hr.find")}
              </button>
            </div>
          </form>

          <div className={styles.paneBody}>
            {aiLimitReached && (
              <p className={styles.notice}>{t("upgrade.searchLimit")}</p>
            )}
            {loading ? (
              <AiThinking
                title={t("ai.thinking")}
                hint={t("ai.thinkingHint")}
              />
            ) : nonce === 0 ? (
              <div className={styles.examples}>
                <p className={styles.muted}>{t("hr.examplesTitle")}</p>
                {EXAMPLES.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={styles.example}
                    onClick={() => {
                      setDraft(t(key));
                      run(t(key));
                    }}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            ) : results.length === 0 ? (
              <div className={styles.empty}>
                <p>{t("hr.noResults")}</p>
              </div>
            ) : (
              <>
                <p className={styles.resultsHead}>
                  {t("hr.found", { count: results.length })}
                  {ranking === "keyword" && (
                    <span>{t("hr.keywordRanking")}</span>
                  )}
                </p>
                <ul className={styles.rows}>
                  {results.map((r) => (
                    <CandidateRow
                      key={r.userId}
                      id={r.userId}
                      name={
                        r.user.name || r.user.tgUsername || t("common.unknown")
                      }
                      avatar={r.user.thumbnailUrl ?? r.user.videoNoteThumbUrl}
                      title={r.user.title}
                      reason={r.matchReason}
                      score={r.score}
                      stage={r.user.shortlist?.stage}
                      selected={r.userId === selectedId}
                      onSelect={setSelectedId}
                    />
                  ))}
                </ul>
              </>
            )}
          </div>
        </section>

        <div className={styles.detailPane}>
          {selected ? (
            <CandidatePanel
              key={selected.userId}
              userId={selected.userId}
              score={selected.score}
              reason={selected.matchReason}
              details={selected.details}
              onClose={() => setSelectedId(null)}
            />
          ) : (
            <PanelPlaceholder />
          )}
        </div>
      </div>
    </div>
  );
}
