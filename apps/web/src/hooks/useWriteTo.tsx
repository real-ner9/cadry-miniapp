import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Vacancy } from "@cadry/types";

import { ContactSheet } from "@/components/ContactSheet/ContactSheet";
import { FilterSheet } from "@/components/FilterSheet/FilterSheet";
import { queryKeys } from "@/lib/queryKeys";
import { useAuthStore } from "@/stores/authStore";
import { openTelegramLink } from "@/telegram/init";
import { useApiQuery } from "./useApiQuery";

/** Who "write" is about. `tgUsername` is set only when contacts are already open with them. */
export interface WritePerson {
  id: string;
  name: string;
  tgUsername: string | null;
}

/**
 * "Write". Telegram usernames are hidden until contacts are open, so there are two roads:
 *
 * - contacts are open (the username is there): the chat opens; someone with
 *   vacancies of their own first picks which one it is about, and the chat
 *   gets a draft naming it with a link through the bot;
 * - not yet: a sheet asks for a short message and sends a contact request.
 *   The person had applied to the sender's vacancy? Then contacts open at once
 *   and the chat follows.
 *
 * `aboutVacancyId` is the vacancy the person was found through (a search by
 * that vacancy, its applicants): then nothing is asked, the message is about
 * it. Pages get it from the `vacancy` parameter of the address.
 *
 * Render `sheet` once on the page and call `write(person)`.
 */
export function useWriteTo(aboutVacancyId?: string | null) {
  const { t } = useTranslation();
  const me = useAuthStore((s) => s.user);
  const { data: vacancies } = useApiQuery<Vacancy[]>(queryKeys.vacancies.byUser(me?.id ?? ""), `/vacancies?userId=${me?.id}`, {
    enabled: !!me?.id,
  });
  const { data: config } = useApiQuery<{ botUrl: string | null }>(["public", "config"], "/public/config", { staleTime: Infinity });
  const [chatWith, setChatWith] = useState<string | null>(null);
  const [asking, setAsking] = useState<{ id: string; name: string } | null>(null);

  const openChat = (username: string, vacancy: Vacancy | undefined) => {
    if (!vacancy || !config?.botUrl) return openTelegramLink(`https://t.me/${username}`);
    const text = t("write.vacancyText", { title: vacancy.title, url: `${config.botUrl}?start=v_${vacancy.id}` });
    openTelegramLink(`https://t.me/${username}?text=${encodeURIComponent(text)}`);
  };

  const write = (person: WritePerson) => {
    if (!person.tgUsername) return setAsking({ id: person.id, name: person.name });
    const about = aboutVacancyId ? vacancies?.find((v) => v.id === aboutVacancyId) : undefined;
    if (about) return openChat(person.tgUsername, about);
    if (vacancies?.length && config?.botUrl) return setChatWith(person.tgUsername);
    openChat(person.tgUsername, undefined);
  };

  const sheet = (
    <>
      <FilterSheet
        open={!!chatWith}
        title={t("write.title")}
        options={[{ id: null, label: t("write.plain") }, ...(vacancies ?? []).map((v) => ({ id: v.id, label: v.title }))]}
        activeId=""
        onSelect={(id) =>
          chatWith &&
          openChat(
            chatWith,
            vacancies?.find((v) => v.id === id),
          )
        }
        onClose={() => setChatWith(null)}
      />
      <ContactSheet person={asking} vacancies={vacancies ?? []} aboutVacancyId={aboutVacancyId} onOpened={openChat} onClose={() => setAsking(null)} />
    </>
  );

  return { write, sheet };
}
