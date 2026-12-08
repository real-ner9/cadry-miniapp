import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FilePdf, Sparkle, UploadSimple } from "@phosphor-icons/react";
import type { ApiResponse, ResumeProfile, User } from "@cadry/types";
import { apiFetch } from "@/lib/api";
import { useFileUpload } from "@/hooks/useFileUpload";
import styles from "./ResumeUpload.module.scss";

interface ResumeUploadProps {
  resumeUrl: string | null;
  /** Server stores the PDF + extracted text and returns the updated user */
  onUploaded: (user: User) => void;
  /**
   * With this, the resume is read after the upload and the form gets what it
   * says (name, title, skills…). Returns how many fields the form took.
   */
  onProfile?: (profile: ResumeProfile) => number;
}

export function ResumeUpload({ resumeUrl, onUploaded, onProfile }: ResumeUploadProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const { upload, uploading, progress, error } = useFileUpload<User>("/api/upload/resume");
  const [reading, setReading] = useState(false);
  const [filled, setFilled] = useState<number | null>(null);

  const handleChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setFilled(null);
    let user: User;
    try {
      user = await upload(file);
    } catch {
      return; /* error state shown below */
    }
    onUploaded(user);
    if (!onProfile || !user.resumeText) return;
    // Reading the resume is a bonus: when AI is off or fails, the form just stays as it was
    setReading(true);
    try {
      const res = await apiFetch<ApiResponse<ResumeProfile>>("/ai/resume-profile", { method: "POST" });
      if (res.data) setFilled(onProfile(res.data));
    } catch {
      /* nothing to fill */
    } finally {
      setReading(false);
    }
  };

  return (
    <div className={styles.wrapper}>
      <input ref={inputRef} type="file" accept="application/pdf,.pdf" className={styles.hidden} onChange={handleChange} />
      <button type="button" className={styles.dropzone} onClick={() => inputRef.current?.click()} disabled={uploading || reading}>
        {uploading ? (
          <span className={styles.status}>{t("edit.uploading", { percent: Math.round(progress) })}</span>
        ) : reading ? (
          <span className={styles.status}>
            <Sparkle size={18} className={styles.reading} />
            {t("edit.readingResume")}
          </span>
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
      {filled !== null && filled > 0 && (
        <span className={styles.filled}>
          <Sparkle size={14} weight="fill" />
          {t("edit.filledFromResume")}
        </span>
      )}
    </div>
  );
}
