import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChatsCircle, PaperPlaneTilt } from "@phosphor-icons/react";
import type { ApiResponse, ContactRequest, ContactResult } from "@cadry/types";

import { Avatar } from "@/components/Avatar/Avatar";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { useHeader } from "@/hooks/useHeader";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { openTelegramLink } from "@/telegram/init";
import { PersonListSkeleton } from "@/components/Skeleton/PersonListSkeleton";
import styles from "./Requests.module.scss";

/**
 * Contact requests: who asked to talk to me (answer here or in the bot) and
 * whom I asked. The vacancy a request is about is on every row.
 */
export function Requests() {
  const { t } = useTranslation();
  const goBack = useBackNavigation("/profile");
  const { data: requests, isLoading } = useApiQuery<ContactRequest[]>(queryKeys.contacts, "/contacts");

  useHeader({ title: t("requests.title"), onBack: goBack }, [t, goBack]);

  const incoming = (requests ?? []).filter((r) => r.direction === "in" && r.status !== "declined");
  const outgoing = (requests ?? []).filter((r) => r.direction === "out");

  return (
    <div className={styles.page}>
      {isLoading ? (
        <PersonListSkeleton count={3} />
      ) : incoming.length + outgoing.length === 0 ? (
        <div className={styles.empty}>
          <ChatsCircle size={48} />
          <h3>{t("requests.empty")}</h3>
          <p>{t("requests.emptyHint")}</p>
        </div>
      ) : (
        <>
          {incoming.length > 0 && (
            <section className={styles.section}>
              <h2 className={styles.heading}>{t("requests.incoming")}</h2>
              {incoming.map((r) => (
                <RequestRow key={r.id} request={r} />
              ))}
            </section>
          )}
          {outgoing.length > 0 && (
            <section className={styles.section}>
              <h2 className={styles.heading}>{t("requests.outgoing")}</h2>
              {outgoing.map((r) => (
                <RequestRow key={r.id} request={r} />
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}

function RequestRow({ request }: { request: ContactRequest }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = request;
  const name = user.name || t("common.unknown");

  const answer = useMutation({
    mutationFn: (accept: boolean) =>
      apiFetch<ApiResponse<ContactResult>>(`/contacts/${request.id}/${accept ? "accept" : "decline"}`, { method: "POST" }).then((r) => r.data!),
    onSuccess: (result) => {
      void qc.invalidateQueries({ queryKey: queryKeys.contacts });
      void qc.invalidateQueries({ queryKey: queryKeys.profile.all });
      if (result.status === "open" && result.tgUsername) openTelegramLink(`https://t.me/${result.tgUsername}`);
    },
  });

  return (
    <article className={styles.row}>
      <button type="button" className={styles.person} onClick={() => navigate(`/user/${user.id}`)}>
        <Avatar src={user.thumbnailUrl ?? user.videoNoteThumbUrl} name={name} size="lg" />
        <span className={styles.info}>
          <span className={styles.name}>{name}</span>
          {user.title && <span className={styles.sub}>{user.title}</span>}
        </span>
      </button>

      {request.vacancy && <p className={styles.vacancy}>{t("requests.about", { title: request.vacancy.title })}</p>}
      {request.message && <p className={styles.message}>{request.message}</p>}

      {request.status === "incoming" ? (
        <div className={styles.actions}>
          <button type="button" className={styles.primary} disabled={answer.isPending} onClick={() => answer.mutate(true)}>
            {t("requests.accept")}
          </button>
          <button type="button" className={styles.secondary} disabled={answer.isPending} onClick={() => answer.mutate(false)}>
            {t("requests.decline")}
          </button>
        </div>
      ) : request.status === "open" && user.tgUsername ? (
        <div className={styles.actions}>
          <button type="button" className={styles.primary} onClick={() => openTelegramLink(`https://t.me/${user.tgUsername}`)}>
            <PaperPlaneTilt size={16} weight="fill" />
            {t("profile.writeInTelegram")}
          </button>
        </div>
      ) : (
        <span className={styles.waiting}>{t("requests.waiting")}</span>
      )}
    </article>
  );
}
