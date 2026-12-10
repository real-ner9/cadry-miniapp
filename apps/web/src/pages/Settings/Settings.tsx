import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { AnimatePresence } from "motion/react";
import { BellRinging, CaretRight, Crown, FileText, ShieldCheck, SpeakerHigh, Translate, Trash } from "@phosphor-icons/react";
import type { Language } from "@cadry/types";
import { ConfirmDialog } from "@/components/ConfirmDialog/ConfirmDialog";
import { Select } from "@/components/Select/Select";
import { ToggleSwitch } from "@/components/ToggleSwitch/ToggleSwitch";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { useHeader } from "@/hooks/useHeader";
import { useUpdateProfile } from "@/hooks/mutations/useUpdateProfile";
import { usePlan } from "@/hooks/useBilling";
import { setLanguage } from "@/i18n";
import { apiFetch } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import { useSoundStore } from "@/stores/soundStore";
import { useAdmin } from "@/stores/adminStore";
import { useOpenPlans } from "@/hooks/useOpenPlans";
import styles from "./Settings.module.scss";

export function Settings() {
  const { t } = useTranslation();
  const admin = useAdmin();
  const openPlans = useOpenPlans();
  const goBack = useBackNavigation("/profile");
  const user = useAuthStore((s) => s.user);
  const soundEnabled = useSoundStore((s) => s.enabled);
  const setSoundEnabled = useSoundStore((s) => s.setEnabled);
  const updateProfile = useUpdateProfile();
  const navigate = useNavigate();
  const { plan } = usePlan();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteState, setDeleteState] = useState<"idle" | "deleting" | "error">("idle");
  const logout = useAuthStore((s) => s.logout);

  useHeader({ title: t("settings.title"), onBack: goBack }, [goBack, t]);

  const handleLanguage = (value: string) => {
    const language = value as Language;
    setLanguage(language);
    updateProfile.mutate({ language });
  };

  const deleteAccount = async () => {
    setConfirmDelete(false);
    setDeleteState("deleting");
    try {
      await apiFetch("/me", { method: "DELETE" });
      // Drop the session and leave the gated pages: any request from here would act for a deleted account
      logout();
      navigate("/goodbye", { replace: true });
    } catch {
      setDeleteState("error");
    }
  };

  return (
    <div className={styles.page}>
      <div className={styles.content}>
        <section className={styles.section}>
          <button type="button" className={`${styles.row} ${styles.linkRow}`} onClick={() => openPlans()}>
            <div className={styles.rowLabel}>
              <Crown size={20} />
              <span>{t("settings.plan")}</span>
            </div>
            <span className={styles.rowValue}>
              {t(`plans.tiers.${plan}.name`)}
              <CaretRight size={16} />
            </span>
          </button>
          <button type="button" className={`${styles.row} ${styles.linkRow}`} onClick={() => navigate("/saved-searches")}>
            <div className={styles.rowLabel}>
              <BellRinging size={20} />
              <span>{t("savedSearches.title")}</span>
            </div>
            <CaretRight size={16} className={styles.rowCaret} />
          </button>
        </section>

        <section className={styles.section}>
          <div className={styles.row}>
            <div className={styles.rowLabel}>
              <Translate size={20} />
              <span>{t("settings.language")}</span>
            </div>
            <Select
              size="sm"
              value={user?.language ?? "en"}
              onChange={handleLanguage}
              options={[
                { value: "en", label: t("settings.english") },
                { value: "ru", label: t("settings.russian") },
              ]}
            />
          </div>
          <div className={styles.row}>
            <ToggleSwitch
              label={t("settings.sound")}
              icon={<SpeakerHigh size={20} />}
              checked={soundEnabled}
              onChange={setSoundEnabled}
            />
          </div>
        </section>

        <section className={styles.section} aria-label={t("settings.legal")}>
          <button type="button" className={`${styles.row} ${styles.linkRow}`} onClick={() => navigate("/legal/terms")}>
            <div className={styles.rowLabel}>
              <FileText size={20} />
              <span>{t("legal.terms")}</span>
            </div>
            <CaretRight size={16} className={styles.rowCaret} />
          </button>
          <button type="button" className={`${styles.row} ${styles.linkRow}`} onClick={() => navigate("/legal/privacy")}>
            <div className={styles.rowLabel}>
              <ShieldCheck size={20} />
              <span>{t("legal.privacy")}</span>
            </div>
            <CaretRight size={16} className={styles.rowCaret} />
          </button>
        </section>

        {/* An admin who is looking at the app as a user gets back to the admin tools from here */}
        {admin.isAdmin && !admin.active && (
          <section className={styles.section}>
            <button type="button" className={`${styles.row} ${styles.linkRow}`} onClick={() => admin.setViewAs("admin")}>
              <div className={styles.rowLabel}>
                <ShieldCheck size={20} />
                <span>{t("admin.back")}</span>
              </div>
              <CaretRight size={16} className={styles.rowCaret} />
            </button>
          </section>
        )}

        <section className={styles.section}>
          <button
            type="button"
            className={`${styles.row} ${styles.linkRow} ${styles.dangerRow}`}
            disabled={deleteState === "deleting"}
            onClick={() => setConfirmDelete(true)}
          >
            <div className={styles.rowLabel}>
              <Trash size={20} />
              <span>{t("account.delete")}</span>
            </div>
          </button>
        </section>
        {deleteState === "error" && <p className={styles.error}>{t("account.deleteFailed")}</p>}

        <p className={styles.about}>
          {t("settings.about")} · @{user?.tgUsername ?? user?.telegramId}
        </p>
      </div>

      <AnimatePresence>
        {confirmDelete && (
          <ConfirmDialog
            title={t("account.deleteTitle")}
            message={t("account.deleteText")}
            confirmLabel={t("account.deleteConfirm")}
            cancelLabel={t("common.cancel")}
            onConfirm={deleteAccount}
            onCancel={() => setConfirmDelete(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
