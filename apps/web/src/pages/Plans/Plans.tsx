import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PlansPanel } from "@/components/PlansPanel/PlansPanel";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { useHeader } from "@/hooks/useHeader";
import styles from "./Plans.module.scss";

/**
 * The plans as a page: the employer workspace (/hr/plans) and a direct link to
 * /plans. Inside the mini app plans open as a sheet over the current screen
 * instead (components/PlansSheet), with the same PlansPanel inside.
 */
export function Plans() {
  const { t } = useTranslation();
  const goBack = useBackNavigation("/profile/settings");
  const [searchParams] = useSearchParams();

  useHeader({ title: t("plans.title"), onBack: goBack }, [goBack, t]);

  // Arriving from a long form (limit redirect) would otherwise keep its scroll position
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className={styles.page}>
      <div className={styles.content}>
        <PlansPanel limit={!!searchParams.get("limit")} />
      </div>
    </div>
  );
}
