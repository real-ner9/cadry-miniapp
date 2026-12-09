import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle, PaperPlaneTilt } from "@phosphor-icons/react";
import type { ApiResponse, ContactResult, CreateContactPayload, Vacancy } from "@cadry/types";
import { CONTACT_MESSAGE_MAX } from "@cadry/types";

import { ApiError, apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { useUpgradeRedirect } from "@/hooks/useUpgradeRedirect";
import styles from "./ContactSheet.module.scss";

interface ContactSheetProps {
  /** Who the request goes to; null keeps the sheet closed. */
  person: { id: string; name: string } | null;
  /** The sender's own vacancies: the request can be about one of them. */
  vacancies: Vacancy[];
  /** Contacts opened at once (the person had applied): go to the chat. */
  onOpened: (username: string, vacancy: Vacancy | undefined) => void;
  onClose: () => void;
}

/**
 * Asking someone to open contacts. Their Telegram username stays hidden until
 * they agree; the bot shows them this message with "Reply" and "Not interested".
 */
export function ContactSheet({ person, vacancies, onOpened, onClose }: ContactSheetProps) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const upgradeOnLimit = useUpgradeRedirect();
  const [vacancyId, setVacancyId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!person) return;
    setVacancyId(vacancies.length === 1 ? vacancies[0].id : null);
    setMessage("");
    setSent(false);
    setError(null);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [person?.id]);

  const send = useMutation({
    mutationFn: (payload: CreateContactPayload) =>
      apiFetch<ApiResponse<ContactResult>>("/contacts", { method: "POST", body: JSON.stringify(payload) }).then((r) => r.data!),
    onSuccess: (result) => {
      void qc.invalidateQueries({ queryKey: queryKeys.contacts });
      void qc.invalidateQueries({ queryKey: queryKeys.profile.all });
      void qc.invalidateQueries({ queryKey: queryKeys.shortlist.all });
      void qc.invalidateQueries({ queryKey: queryKeys.vacancies.all });
      if (result.status === "open" && result.tgUsername) {
        onOpened(
          result.tgUsername,
          vacancies.find((v) => v.id === vacancyId),
        );
        onClose();
        return;
      }
      setSent(true);
    },
    onError: (err) => {
      if (upgradeOnLimit(err)) return onClose();
      setError(err instanceof ApiError && err.code === "no_username" ? t("contact.noUsername") : t("contact.failed"));
    },
  });

  return createPortal(
    <AnimatePresence>
      {person && (
        <div className={styles.wrap}>
          <motion.div
            className={styles.backdrop}
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          />
          <motion.div
            className={styles.sheet}
            role="dialog"
            aria-modal="true"
            aria-label={t("contact.title", { name: person.name })}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 420, damping: 38 }}
          >
            <span className={styles.grabber} />
            {sent ? (
              <div className={styles.done}>
                <CheckCircle size={44} weight="fill" className={styles.doneIcon} />
                <h2 className={styles.title}>{t("contact.sentTitle")}</h2>
                <p className={styles.text}>{t("contact.sentText", { name: person.name })}</p>
                <button type="button" className={styles.submit} onClick={onClose}>
                  {t("contact.ok")}
                </button>
              </div>
            ) : (
              <>
                <h2 className={styles.title}>{t("contact.title", { name: person.name })}</h2>
                <p className={styles.text}>{t("contact.hint")}</p>

                {vacancies.length > 0 && (
                  <div className={styles.vacancies} role="group" aria-label={t("contact.about")}>
                    <button
                      type="button"
                      className={`${styles.chip} ${vacancyId === null ? styles.chipOn : ""}`}
                      aria-pressed={vacancyId === null}
                      onClick={() => setVacancyId(null)}
                    >
                      {t("contact.noVacancy")}
                    </button>
                    {vacancies.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        className={`${styles.chip} ${vacancyId === v.id ? styles.chipOn : ""}`}
                        aria-pressed={vacancyId === v.id}
                        onClick={() => setVacancyId(v.id)}
                      >
                        {v.title}
                      </button>
                    ))}
                  </div>
                )}

                <textarea
                  className={styles.message}
                  value={message}
                  onChange={(e) => setMessage(e.target.value.slice(0, CONTACT_MESSAGE_MAX))}
                  placeholder={t("contact.placeholder")}
                  aria-label={t("contact.placeholder")}
                  rows={4}
                />
                <div className={styles.footer}>
                  <span className={styles.counter}>
                    {message.length}/{CONTACT_MESSAGE_MAX}
                  </span>
                  {error && <span className={styles.error}>{error}</span>}
                </div>
                <button
                  type="button"
                  className={styles.submit}
                  disabled={send.isPending}
                  onClick={() => {
                    setError(null);
                    send.mutate({ userId: person.id, ...(vacancyId && { vacancyId }), message: message.trim() });
                  }}
                >
                  <PaperPlaneTilt size={18} weight="fill" />
                  {t("contact.send")}
                </button>
              </>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
