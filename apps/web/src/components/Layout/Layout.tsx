import { Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Navbar } from "@/components/Navbar/Navbar";
import { MobileHeader } from "@/components/MobileHeader/MobileHeader";
import { ErrorBoundary } from "@/components/ErrorBoundary/ErrorBoundary";
import { PlansSheet } from "@/components/PlansSheet/PlansSheet";
import styles from "./Layout.module.scss";

/**
 * App shell: optional page header (driven by useHeader), the routed page,
 * and the bottom tab bar. Pages own their top padding — the header is
 * fixed and every page knows whether it renders one.
 */
export function Layout() {
  const { t } = useTranslation();
  const location = useLocation();
  // Full-screen flows and the public documents have no tab bar
  const isOnboarding = ["/onboarding", "/consent", "/legal/", "/goodbye"].some((p) => location.pathname.startsWith(p));

  return (
    <div className={styles.layout}>
      <MobileHeader />
      <div className={`${styles.body} ${isOnboarding ? styles.bodyNoNav : ""}`}>
        <main className={styles.main}>
          <ErrorBoundary
            fallback={
              <div className={styles.errorFallback}>
                <h2>{t("common.error")}</h2>
                <button type="button" onClick={() => window.location.reload()}>
                  {t("common.retry")}
                </button>
              </div>
            }
          >
            <Outlet />
          </ErrorBoundary>
        </main>
      </div>
      {!isOnboarding && <Navbar />}
      <PlansSheet />
    </div>
  );
}
