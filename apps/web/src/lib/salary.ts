import type { VacancyCurrency } from "@cadry/types";

const SIGN: Record<VacancyCurrency, string> = { RUB: "₽", USD: "$", EUR: "€", USDT: "USDT" };

export const money = (amount: number, currency: VacancyCurrency) =>
  `${amount.toLocaleString("ru-RU").replace(/ | /g, " ")} ${SIGN[currency]}`;

type Translate = (key: string, vars?: Record<string, unknown>) => string;

/** "200 000 – 300 000 ₽", "от 200 000 ₽", "до 5 000 $"; null when the vacancy states no pay */
export function salaryText(
  v: { salaryFrom?: number | null; salaryTo?: number | null; currency?: VacancyCurrency | "" | null },
  t: Translate,
): string | null {
  const from = v.salaryFrom || 0;
  const to = v.salaryTo || 0;
  if (!v.currency || (!from && !to)) return null;
  if (from && to) {
    return from === to ? money(from, v.currency) : `${from.toLocaleString("ru-RU").replace(/ | /g, " ")} – ${money(to, v.currency)}`;
  }
  return from ? t("jobs.salaryFromValue", { value: money(from, v.currency) }) : t("jobs.salaryToValue", { value: money(to, v.currency) });
}
