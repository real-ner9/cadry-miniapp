import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Vacancy } from "@cadry/types";

import { FilterSheet } from "@/components/FilterSheet/FilterSheet";
import { queryKeys } from "@/lib/queryKeys";
import { useAuthStore } from "@/stores/authStore";
import { openTelegramLink } from "@/telegram/init";
import { useApiQuery } from "./useApiQuery";

/**
 * "Write in Telegram". Someone with vacancies of their own is first asked
 * which one the message is about: the chat then opens with a draft that names
 * the vacancy and links to it through the bot. Everyone else goes straight to
 * the chat. Render `sheet` once on the page and call `write(username)`.
 */
export function useWriteTo() {
  const { t } = useTranslation();
  const me = useAuthStore((s) => s.user);
  const { data: vacancies } = useApiQuery<Vacancy[]>(queryKeys.vacancies.byUser(me?.id ?? ""), `/vacancies?userId=${me?.id}`, {
    enabled: !!me?.id,
  });
  const { data: config } = useApiQuery<{ botUrl: string | null }>(["public", "config"], "/public/config", { staleTime: Infinity });
  const [username, setUsername] = useState<string | null>(null);

  const open = (to: string, vacancyId: string | null) => {
    const vacancy = vacancies?.find((v) => v.id === vacancyId);
    if (!vacancy || !config?.botUrl) return openTelegramLink(`https://t.me/${to}`);
    const text = t("write.vacancyText", { title: vacancy.title, url: `${config.botUrl}?start=v_${vacancy.id}` });
    openTelegramLink(`https://t.me/${to}?text=${encodeURIComponent(text)}`);
  };

  const write = (to: string) => (vacancies?.length && config?.botUrl ? setUsername(to) : open(to, null));

  const sheet = (
    <FilterSheet
      open={!!username}
      title={t("write.title")}
      options={[{ id: null, label: t("write.plain") }, ...(vacancies ?? []).map((v) => ({ id: v.id, label: v.title }))]}
      activeId=""
      onSelect={(id) => username && open(username, id)}
      onClose={() => setUsername(null)}
    />
  );

  return { write, sheet };
}
