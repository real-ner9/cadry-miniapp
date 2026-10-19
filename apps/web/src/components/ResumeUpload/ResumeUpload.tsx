import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { FilePdf, UploadSimple } from "@phosphor-icons/react";
import type { User } from "@cadry/types";
import { useFileUpload } from "@/hooks/useFileUpload";
import styles from "./ResumeUpload.module.scss";

interface ResumeUploadProps {
  resumeUrl: string | null;
  /** Server stores the PDF + extracted text and returns the updated user */
  onUploaded: (user: User) => void;
}

export function ResumeUpload({ resumeUrl, onUploaded }: ResumeUploadProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const { upload, uploading, progress, error } = useFileUpload<User>("/api/upload/resume");

  const handleChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      onUploaded(await upload(file));
    } catch {
      /* error state shown below */
    }
  };

  return (
    <div className={styles.wrapper}>
      <input ref={inputRef} type="file" accept="application/pdf,.pdf" className={styles.hidden} onChange={handleChange} />
      <button type="button" className={styles.dropzone} onClick={() => inputRef.current?.click()} disabled={uploading}>
        {uploading ? (
          <span className={styles.status}>{t("edit.uploading", { percent: Math.round(progress) })}</span>
        ) : resumeUrl ? (
          <span className={styles.status}>
            <FilePdf size={18} weight="fill" className={styles.pdfIcon} />
            {t("edit.currentResume")}
            <span className={styles.replace}>{t("edit.replaceResume")}</span>
          </span>
        ) : (
          <span className={styles.status}>
            <UploadSimple size={18} />
            {t("edit.uploadResume")}
          </span>
        )}
      </button>
      {error && <span className={styles.error}>{error}</span>}
    </div>
  );
}
