import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle, PaperPlaneTilt } from "@phosphor-icons/react";
import type { ApiResponse, ContactResult, CreateContactPayload, Vacancy } from "@cadry/types";
import { CONTACT_MESSAGE_MAX } from "@cadry/types";

import { BottomSheet } from "@/components/BottomSheet/BottomSheet";
import { ApiError, apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { useUpgradeRedirect } from "@/hooks/useUpgradeRedirect";
import styles from "./ContactSheet.module.scss";

interface ContactSheetProps {
  /** Who the request goes to; null keeps the sheet closed. */
  person: { id: string; name: string } | null;
  /** The sender's own vacancies: the request can be about one of them. */
  vacancies: Vacancy[];
  /** The vacancy the person was found through: chosen from the start */
  aboutVacancyId?: string | null;
  /** Contacts opened at once (the person had applied): go to the chat. */
  onOpened: (username: string, vacancy: Vacancy | undefined) => void;
  onClose: () => void;
}

/**
 * Asking someone to open contacts. Their Telegram username stays hidden until
 * they agree; the bot shows them this message with "Reply" and "Not interested".
 */
export function ContactSheet({ person, vacancies, aboutVacancyId, onOpened, onClose }: ContactSheetProps) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const upgradeOnLimit = useUpgradeRedirect();
  const [vacancyId, setVacancyId] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Who the sheet shows while it slides away, when `person` is already null
  const [shown, setShown] = useState(person);

  useEffect(() => {
    if (!person) return;
    setShown(person);
    const about = aboutVacancyId && vacancies.some((v) => v.id === aboutVacancyId) ? aboutVacancyId : null;
    setVacancyId(about ?? (vacancies.length === 1 ? vacancies[0].id : null));
    setMessage("");
    setSent(false);
    setError(null);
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

  const who = person ?? shown;
  const title = t("contact.title", { name: who?.name });

  return (
    <BottomSheet open={!!person} onClose={onClose} title={sent ? undefined : title} ariaLabel={title}>
      <div className={styles.content}>
        {sent ? (
          <div className={styles.done}>
            <CheckCircle size={44} weight="fill" className={styles.doneIcon} />
            <h3 className={styles.doneTitle}>{t("contact.sentTitle")}</h3>
            <p className={styles.text}>{t("contact.sentText", { name: who?.name })}</p>
            <button type="button" className={styles.submit} onClick={onClose}>
              {t("contact.ok")}
            </button>
          </div>
        ) : (
          <>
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
                if (!person) return;
                setError(null);
                send.mutate({ userId: person.id, ...(vacancyId && { vacancyId }), message: message.trim() });
              }}
            >
              <PaperPlaneTilt size={18} weight="fill" />
              {t("contact.send")}
            </button>
          </>
        )}
      </div>
    </BottomSheet>
  );
}
