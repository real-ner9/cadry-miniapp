import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FileText, ShieldCheck } from "@phosphor-icons/react";
import { LEGAL_VERSION, type ApiResponse, type User } from "@cadry/types";
import { Button } from "@/components/Button/Button";
import { apiFetch } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import styles from "./Consent.module.scss";

/**
 * First screen for new users, and again after the documents change: the
 * video note is personal data, so nothing is collected before this.
 */
export function Consent({ next }: { next?: string } = {}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const updateUser = useAuthStore((s) => s.updateUser);
  const [checked, setChecked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const from = next ?? (location.state as { from?: string } | null)?.from ?? "/";
  if (user?.consentVersion === LEGAL_VERSION) return <Navigate to={from} replace />;
  // An older version accepted before: this is an update, not a first visit
  const updated = !!user?.consentVersion;

  const accept = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await apiFetch<ApiResponse<User>>("/me/consent", {
        method: "POST",
        body: JSON.stringify({ version: LEGAL_VERSION }),
      });
      if (res.data) updateUser(res.data);
      navigate(from, { replace: true });
    } catch {
      setError(t("common.error"));
      setSaving(false);
    }
  };

  return (
    <div className={styles.page}>
      <img src="/brand/brand-logo.svg" alt="Cadry" className={styles.logo} />
      <div className={styles.iconWrap}>
        <ShieldCheck size={40} weight="fill" />
      </div>
      <h1 className={styles.title}>{updated ? t("legal.updatedTitle") : t("legal.consentTitle")}</h1>
      <p className={styles.text}>{updated ? t("legal.updatedText") : t("legal.consentText")}</p>

      <ul className={styles.points}>
        <li>{t("legal.pointVisible")}</li>
        <li>{t("legal.pointAi")}</li>
        <li>{t("legal.pointDelete")}</li>
      </ul>

      <div className={styles.docs}>
        <Link to="/legal/terms" state={{ from: location.pathname }} className={styles.docLink}>
          <FileText size={18} />
          {t("legal.terms")}
        </Link>
        <Link to="/legal/privacy" state={{ from: location.pathname }} className={styles.docLink}>
          <FileText size={18} />
          {t("legal.privacy")}
        </Link>
      </div>

      <div className={styles.actions}>
        <label className={styles.check}>
          <input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} />
          <span>{t("legal.checkbox")}</span>
        </label>
        {error && <p className={styles.error}>{error}</p>}
        <Button variant="primary" size="lg" disabled={!checked || saving} onClick={accept}>
          {t("legal.accept")}
        </Button>
      </div>
    </div>
  );
}
