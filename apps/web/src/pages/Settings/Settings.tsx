import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { BellRinging, CaretRight, Crown, SpeakerHigh, Translate } from "@phosphor-icons/react";
import type { Language } from "@cadry/types";
import { Select } from "@/components/Select/Select";
import { ToggleSwitch } from "@/components/ToggleSwitch/ToggleSwitch";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { useHeader } from "@/hooks/useHeader";
import { useUpdateProfile } from "@/hooks/mutations/useUpdateProfile";
import { usePlan } from "@/hooks/useBilling";
import { setLanguage } from "@/i18n";
import { useAuthStore } from "@/stores/authStore";
import { useSoundStore } from "@/stores/soundStore";
import styles from "./Settings.module.scss";

export function Settings() {
  const { t } = useTranslation();
  const goBack = useBackNavigation("/profile");
  const user = useAuthStore((s) => s.user);
  const soundEnabled = useSoundStore((s) => s.enabled);
  const setSoundEnabled = useSoundStore((s) => s.setEnabled);
  const updateProfile = useUpdateProfile();
  const navigate = useNavigate();
  const { plan } = usePlan();

  useHeader({ title: t("settings.title"), onBack: goBack }, [goBack, t]);

  const handleLanguage = (value: string) => {
    const language = value as Language;
    setLanguage(language);
    updateProfile.mutate({ language });
  };

  return (
    <div className={styles.page}>
      <div className={styles.content}>
        <section className={styles.section}>
          <button type="button" className={`${styles.row} ${styles.linkRow}`} onClick={() => navigate("/plans")}>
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

        <p className={styles.about}>
          {t("settings.about")} · @{user?.tgUsername ?? user?.telegramId}
        </p>
      </div>
    </div>
  );
}
