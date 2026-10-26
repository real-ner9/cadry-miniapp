import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { LEGAL_VERSION } from "@cadry/types";
import { useAuthStore } from "@/stores/authStore";
import { Button } from "@/components/Button/Button";
import styles from "./RequireAuth.module.scss";

/** Waits for the Telegram initData exchange; shows a retry screen on failure. */
export function RequireAuth() {
  const { t } = useTranslation();
  const status = useAuthStore((s) => s.status);
  const error = useAuthStore((s) => s.error);
  const reauth = useAuthStore((s) => s.reauth);

  // index.html keeps its splash on top until status settles
  if (status === "idle" || status === "loading") return null;

  if (status === "error") {
    return (
      <div className={styles.screen}>
        <img src="/brand/brand-logo.svg" alt="Cadry" className={styles.logo} />
        <h2 className={styles.title}>{t("auth.failedTitle")}</h2>
        <p className={styles.text}>{t("auth.failedText")}</p>
        {error && <p className={styles.detail}>{error}</p>}
        <Button variant="secondary" onClick={() => void reauth()}>
          {t("auth.retry")}
        </Button>
      </div>
    );
  }

  return <Outlet />;
}

/** Gate: nothing is collected before the user accepts the current terms + privacy policy. */
export function RequireConsent() {
  const user = useAuthStore((s) => s.user);
  const location = useLocation();

  if (user && user.consentVersion !== LEGAL_VERSION) {
    return <Navigate to="/consent" state={{ from: location.pathname + location.search }} replace />;
  }
  return <Outlet />;
}

/** Gate: new users go through /onboarding (video note + mini form) first. */
export function RequireOnboarded() {
  const user = useAuthStore((s) => s.user);
  const location = useLocation();

  if (user && !user.onboarded) {
    return <Navigate to="/onboarding" state={{ from: location.pathname }} replace />;
  }
  return <Outlet />;
}
