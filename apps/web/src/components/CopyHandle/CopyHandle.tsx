import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, Copy } from "@phosphor-icons/react";
import styles from "./CopyHandle.module.scss";

/** A Telegram @username as a page title; a tap copies it. */
export function CopyHandle({ username }: { username: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    const text = `@${username}`;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Older webviews have no async clipboard: copy through a hidden field
      const field = document.createElement("textarea");
      field.value = text;
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      field.select();
      document.execCommand("copy");
      field.remove();
    }
    setCopied(true);
  };

  return (
    <button type="button" className={styles.handle} onClick={copy} aria-label={t("profile.copyUsername")}>
      <span className={styles.text}>{copied ? t("common.copied") : `@${username}`}</span>
      {copied ? <Check size={14} weight="bold" className={styles.done} /> : <Copy size={14} className={styles.icon} />}
    </button>
  );
}
