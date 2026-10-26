import { useTranslation } from "react-i18next";
import { Button } from "@/components/Button/Button";
import { closeMiniApp, isInTelegram } from "@/telegram/init";
import styles from "./Legal.module.scss";

/** Shown after the account is deleted; public, the session is already gone. */
export function AccountDeleted() {
  const { t } = useTranslation();
  return (
    <div className={styles.page}>
      <div className={`${styles.content} ${styles.goodbye}`}>
        <img src="/brand/brand-logo.svg" alt="Cadry" className={styles.logo} />
        <h1 className={styles.title}>{t("account.deletedTitle")}</h1>
        <p className={styles.intro}>{t("account.deletedText")}</p>
        {isInTelegram() && (
          <Button variant="secondary" onClick={closeMiniApp}>
            {t("common.close")}
          </Button>
        )}
      </div>
    </div>
  );
}
