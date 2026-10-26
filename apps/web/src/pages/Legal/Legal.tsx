import { Navigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { Language } from "@cadry/types";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { useHeader } from "@/hooks/useHeader";
import { getLegalDocument, isLegalDocId } from "@/legal/documents";
import styles from "./Legal.module.scss";

/** Privacy policy and terms of use. Public: BotFather and the bot link here. */
export function Legal() {
  const { t, i18n } = useTranslation();
  const { doc } = useParams<{ doc: string }>();
  const goBack = useBackNavigation("/");

  // The full document names don't fit a phone header; the page has them as its h1
  useHeader({ title: t("settings.legal"), onBack: goBack }, [goBack, t]);

  if (!isLegalDocId(doc)) return <Navigate to="/legal/privacy" replace />;
  const document = getLegalDocument(doc, (i18n.language === "ru" ? "ru" : "en") as Language);

  return (
    <div className={styles.page}>
      <article className={styles.content}>
        <div className={styles.heading}>
          <h1 className={styles.title}>{document.title}</h1>
          <span className={styles.version}>{document.version}</span>
        </div>
        <p className={styles.intro}>{document.intro}</p>
        {document.sections.map((section) => (
          <section key={section.title} className={styles.section}>
            <h2 className={styles.sectionTitle}>{section.title}</h2>
            {section.paragraphs?.map((p) => (
              <p key={p} className={styles.text}>
                {p}
              </p>
            ))}
            {section.list && (
              <ul className={styles.list}>
                {section.list.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </article>
    </div>
  );
}
