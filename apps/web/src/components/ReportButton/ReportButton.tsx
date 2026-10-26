import { useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Flag } from "@phosphor-icons/react";
import { REPORT_REASONS, type ReportReason, type ReportTarget } from "@cadry/types";
import { Button } from "@/components/Button/Button";
import { apiFetch } from "@/lib/api";
import styles from "./ReportButton.module.scss";

/** "Report" link + dialog with reasons; the report goes to moderators in the bot. */
export function ReportButton({ targetType, targetId }: { targetType: ReportTarget; targetId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [comment, setComment] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  const close = () => {
    setOpen(false);
    setReason(null);
    setComment("");
    setStatus("idle");
  };

  const send = async () => {
    if (!reason) return;
    setStatus("sending");
    try {
      await apiFetch("/reports", {
        method: "POST",
        body: JSON.stringify({ targetType, targetId, reason, comment: comment.trim() || undefined }),
      });
      setStatus("sent");
    } catch {
      setStatus("error");
    }
  };

  return (
    <>
      <button type="button" className={styles.trigger} onClick={() => setOpen(true)}>
        <Flag size={14} />
        {t(targetType === "user" ? "report.profile" : "report.vacancy")}
      </button>

      {open &&
        createPortal(
          <div className={styles.overlay}>
            <div className={styles.backdrop} onClick={close} />
            <div className={styles.card} role="dialog" aria-modal="true" aria-labelledby="report-title">
              {status === "sent" ? (
                <>
                  <h3 id="report-title" className={styles.title}>
                    {t("report.sentTitle")}
                  </h3>
                  <p className={styles.text}>{t("report.sentText")}</p>
                  <Button variant="secondary" onClick={close}>
                    {t("common.close")}
                  </Button>
                </>
              ) : (
                <>
                  <h3 id="report-title" className={styles.title}>
                    {t("report.title")}
                  </h3>
                  <div className={styles.reasons} role="radiogroup">
                    {REPORT_REASONS.map((r) => (
                      <label key={r} className={`${styles.reason} ${reason === r ? styles.selected : ""}`}>
                        <input type="radio" name="report-reason" checked={reason === r} onChange={() => setReason(r)} />
                        {t(`report.reasons.${r}`)}
                      </label>
                    ))}
                  </div>
                  <textarea
                    className={styles.comment}
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    placeholder={t("report.comment")}
                    maxLength={500}
                    rows={3}
                  />
                  {status === "error" && <p className={styles.error}>{t("common.error")}</p>}
                  <div className={styles.actions}>
                    <Button variant="secondary" onClick={close}>
                      {t("common.cancel")}
                    </Button>
                    <Button variant="primary" disabled={!reason || status === "sending"} onClick={send}>
                      {t("report.send")}
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
