import { useState } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { User } from "@cadry/types";

import { Button } from "@/components/Button/Button";
import { PdfView } from "@/components/PdfView/PdfView";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { useHeader } from "@/hooks/useHeader";
import { queryKeys } from "@/lib/queryKeys";
import styles from "./Resume.module.scss";

export function Resume() {
  const { t } = useTranslation();
  const { id } = useParams<{ id: string }>();
  const goBack = useBackNavigation(`/user/${id}`);

  const [view, setView] = useState<"original" | "text">("original");

  useHeader({ title: t("resume.title"), onBack: goBack, autoHide: true }, [goBack, t]);

  const { data: user, isLoading, error } = useApiQuery<User>(queryKeys.profile.byId(id!), `/users/${id}`, {
    enabled: !!id,
  });

  if (isLoading) {
    return (
      <div className={styles.loading}>
        <div className={styles.spinner} />
        <p>{t("common.loading")}</p>
      </div>
    );
  }

  if (error || !user) {
    return (
      <div className={styles.error}>
        <h2>{t("resume.notFound")}</h2>
        <Button variant="secondary" onClick={goBack}>
          {t("common.back")}
        </Button>
      </div>
    );
  }

  if (!user.resumeText && !user.resumeUrl) {
    return (
      <div className={styles.error}>
        <h2>{t("resume.noResume")}</h2>
        <p>{t("resume.noResumeHint")}</p>
        <Button variant="secondary" onClick={goBack}>
          {t("resume.backToProfile")}
        </Button>
      </div>
    );
  }

  const text = user.resumeText ? (
    <>
      <div className={styles.header}>
        <div className={styles.headerContent}>
          <h1 className={styles.name}>{user.name}</h1>
          <p className={styles.title}>{user.title}</p>
        </div>
      </div>
      <div className={styles.body}>
        <div className={styles.text}>{user.resumeText}</div>
      </div>
    </>
  ) : null;

  const both = Boolean(user.resumeUrl && user.resumeText);

  return (
    <div className={styles.resume}>
      {both && (
        <div className={styles.switch} role="tablist">
          {(["original", "text"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              className={view === v ? styles.switchOn : ""}
              onClick={() => setView(v)}
            >
              {t(`resume.${v}`)}
            </button>
          ))}
        </div>
      )}

      {user.resumeUrl && view === "original" ? (
        <div className={styles.viewer}>
          <PdfView url={user.resumeUrl} fallback={text} />
          <p className={styles.hint}>{t("resume.zoomHint")}</p>
        </div>
      ) : (
        text
      )}

      {user.resumeUrl && (
        <div className={styles.actions}>
          <Button variant="primary" href={user.resumeUrl}>
            {t("resume.download")}
          </Button>
        </div>
      )}
    </div>
  );
}
