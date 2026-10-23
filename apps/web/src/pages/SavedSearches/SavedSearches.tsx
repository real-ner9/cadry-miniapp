import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BellRinging, Trash } from "@phosphor-icons/react";
import { UpgradeCard } from "@/components/UpgradeCard/UpgradeCard";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { usePlan } from "@/hooks/useBilling";
import { useHeader } from "@/hooks/useHeader";
import { useSavedSearchMutations, useSavedSearches } from "@/hooks/useSavedSearches";
import { useAISearchStore } from "@/stores/aiSearchStore";
import styles from "./SavedSearches.module.scss";

/** Pro+: AI searches the bot re-runs hourly against new profiles. */
export function SavedSearches() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const goBack = useBackNavigation("/");
  const { has } = usePlan();
  const enabled = has("savedSearches");
  const { data: searches, isLoading } = useSavedSearches();
  const { remove } = useSavedSearchMutations();

  useHeader({ title: t("savedSearches.title"), onBack: goBack }, [goBack, t]);

  const run = (query: string, vacancyId: string | null) => {
    const store = useAISearchStore.getState();
    store.setText(query);
    store.setVacancyId(vacancyId);
    store.submitSearch(query);
    navigate("/?tab=ai");
  };

  return (
    <div className={styles.page}>
      <div className={styles.content}>
        {!enabled && <UpgradeCard plan="pro" text={t("plans.feature.savedSearches")} />}

        {!isLoading && (searches ?? []).length === 0 ? (
          <div className={styles.empty}>
            <BellRinging size={44} />
            <h3>{t("savedSearches.empty")}</h3>
            <p>{t("savedSearches.emptyHint")}</p>
          </div>
        ) : (
          <div className={styles.list}>
            {(searches ?? []).map((s) => (
              <div key={s.id} className={styles.row}>
                <button type="button" className={styles.main} onClick={() => run(s.query, s.vacancyId)}>
                  <span className={styles.query}>{s.query || s.vacancyTitle}</span>
                  {s.vacancyTitle && s.query && (
                    <span className={styles.meta}>{t("savedSearches.forVacancy", { title: s.vacancyTitle })}</span>
                  )}
                  <span className={styles.meta}>{t("savedSearches.notified", { count: s.notifiedCount })}</span>
                </button>
                <button
                  type="button"
                  className={styles.remove}
                  onClick={() => remove.mutate(s.id)}
                  aria-label={t("savedSearches.remove")}
                >
                  <Trash size={18} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
