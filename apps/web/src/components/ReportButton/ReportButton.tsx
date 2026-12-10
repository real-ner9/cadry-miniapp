import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Flag } from "@phosphor-icons/react";
import { REPORT_REASONS, type ReportReason, type ReportTarget } from "@cadry/types";
import { BottomSheet } from "@/components/BottomSheet/BottomSheet";
import { Button } from "@/components/Button/Button";
import { apiFetch } from "@/lib/api";
import styles from "./ReportButton.module.scss";

/** "Report" link + a sheet with reasons; the report goes to moderators in the bot. */
export function ReportButton({ targetType, targetId }: { targetType: ReportTarget; targetId: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [comment, setComment] = useState("");
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");

  // Cleared on opening, not on closing: the sheet still shows its content while it slides away
  const show = () => {
    setReason(null);
    setComment("");
    setStatus("idle");
    setOpen(true);
  };
  const close = () => setOpen(false);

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
      <button type="button" className={styles.trigger} onClick={show}>
        <Flag size={14} />
        {t(targetType === "user" ? "report.profile" : "report.vacancy")}
      </button>

      <BottomSheet open={open} onClose={close} title={t(status === "sent" ? "report.sentTitle" : "report.title")}>
        {status === "sent" ? (
          <div className={styles.form}>
            <p className={styles.text}>{t("report.sentText")}</p>
            <Button variant="secondary" onClick={close}>
              {t("common.close")}
            </Button>
          </div>
        ) : (
          <div className={styles.form}>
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
            <Button variant="primary" disabled={!reason || status === "sending"} onClick={send}>
              {t("report.send")}
            </Button>
          </div>
        )}
      </BottomSheet>
    </>
  );
}
