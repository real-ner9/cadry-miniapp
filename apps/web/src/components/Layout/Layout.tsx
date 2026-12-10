import { useLayoutEffect, useRef } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Navbar } from "@/components/Navbar/Navbar";
import { MobileHeader } from "@/components/MobileHeader/MobileHeader";
import { ErrorBoundary } from "@/components/ErrorBoundary/ErrorBoundary";
import { useSwipeNav } from "@/hooks/useSwipeNav";
import { mountSlide, screenCommitted } from "@/lib/screenSlide";
import { useAISearchStore } from "@/stores/aiSearchStore";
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

  // The two wrappers a slide between screens works on (lib/screenSlide)
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const homeTab = useAISearchStore((s) => s.mode);
  useLayoutEffect(() => {
    mountSlide(outerRef.current, innerRef.current);
    return () => mountSlide(null, null);
  }, []);
  // The new screen is in the DOM: a slide waiting for it can bring it in
  useLayoutEffect(() => screenCommitted(), [location.pathname, homeTab]);
  useSwipeNav();

  return (
    <div className={styles.layout}>
      <div className={`${styles.body} ${isOnboarding ? styles.bodyNoNav : ""}`}>
        <main className={styles.main}>
          <div ref={outerRef}>
            <MobileHeader />
            <div ref={innerRef} data-slide-inner="">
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
            </div>
          </div>
        </main>
      </div>
      {!isOnboarding && <Navbar />}
    </div>
  );
}
