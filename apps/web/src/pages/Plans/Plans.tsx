import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Minus } from "@phosphor-icons/react";
import type { Plan, PlanFeature } from "@cadry/types";
import { PLANS, PLAN_LIMITS } from "@cadry/types";
import { Button } from "@/components/Button/Button";
import { useBackNavigation } from "@/hooks/useBackNavigation";
import { useBilling } from "@/hooks/useBilling";
import { useHeader } from "@/hooks/useHeader";
import { apiFetch } from "@/lib/api";
import { queryKeys } from "@/lib/queryKeys";
import { isInTelegram, openInvoice } from "@/telegram/init";
import styles from "./Plans.module.scss";

const FEATURES: PlanFeature[] = [
  "detailedReasons",
  "applicantScoring",
  "savedSearches",
  "profileViewers",
  "deepAnalysis",
  "compare",
  "vacancyWriter",
];

const RANK: Record<Plan, number> = { free: 0, pro: 1, max: 2 };

export function Plans() {
  const { t, i18n } = useTranslation();
  const goBack = useBackNavigation("/profile/settings");
  const [searchParams] = useSearchParams();
  const qc = useQueryClient();
  const { data: billing } = useBilling();
  const [busy, setBusy] = useState<Plan | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useHeader({ title: t("plans.title"), onBack: goBack }, [goBack, t]);

  // Arriving from a long form (limit redirect) would otherwise keep its scroll position
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const current = billing?.plan ?? "free";
  const inTelegram = isInTelegram();
  const devMode = import.meta.env.DEV && !inTelegram;

  const refreshBilling = () => qc.invalidateQueries({ queryKey: queryKeys.billing });

  const buy = async (plan: Exclude<Plan, "free">) => {
    const planName = t(`plans.tiers.${plan}.name`);
    setBusy(plan);
    setNotice(null);
    try {
      if (devMode) {
        await apiFetch("/billing/dev-activate", { method: "POST", body: JSON.stringify({ plan }) });
        setNotice(t("plans.paid", { plan: planName }));
        await refreshBilling();
        return;
      }
      const res = await apiFetch<{ success: boolean; data: { url: string } }>("/billing/invoice", {
        method: "POST",
        body: JSON.stringify({ plan }),
      });
      const status = await openInvoice(res.data.url);
      if (status === "paid") {
        setNotice(t("plans.paid", { plan: planName }));
        // The bot applies the payment when Telegram delivers it, usually within a second or two
        for (const delay of [800, 2500, 6000]) setTimeout(refreshBilling, delay);
      } else if (status === "cancelled") {
        setNotice(t("plans.cancelled"));
      } else if (status === "failed") {
        setNotice(t("plans.failed"));
      }
    } catch {
      setNotice(t("plans.failed"));
    } finally {
      setBusy(null);
    }
  };

  const untilDate = billing?.planUntil
    ? new Date(billing.planUntil).toLocaleDateString(i18n.language === "ru" ? "ru-RU" : "en-GB", {
        day: "numeric",
        month: "long",
      })
    : null;

  return (
    <div className={styles.page}>
      <div className={styles.content}>
        <p className={styles.subtitle}>{t("plans.subtitle")}</p>
        {searchParams.get("limit") && <div className={styles.limitBanner}>{t("upgrade.limit")}</div>}
        {notice && <div className={styles.notice}>{notice}</div>}

        {PLANS.map((plan) => {
          const limits = PLAN_LIMITS[plan];
          const isCurrent = plan === current;
          const planName = t(`plans.tiers.${plan}.name`);
          return (
            <section key={plan} className={`${styles.card} ${styles[plan]} ${isCurrent ? styles.current : ""}`} data-plan={plan}>
              <div className={styles.cardHead}>
                <div className={styles.nameRow}>
                  <h2 className={styles.name}>{planName}</h2>
                  {isCurrent && <span className={styles.currentBadge}>{t("plans.current")}</span>}
                </div>
                <span className={styles.tagline}>{t(`plans.tiers.${plan}.tagline`)}</span>
                <span className={styles.price}>
                  {limits.priceStars ? t("plans.perMonth", { stars: limits.priceStars }) : t("plans.free")}
                </span>
                {isCurrent && untilDate && <span className={styles.until}>{t("plans.until", { date: untilDate })}</span>}
                {isCurrent && billing && (
                  <span className={styles.until}>
                    {t("plans.usageToday", { used: billing.usage.search, limit: limits.daily.search })}
                  </span>
                )}
              </div>

              <ul className={styles.features}>
                <li>
                  <Check size={16} weight="bold" className={styles.on} />
                  {t(`plans.model.${plan}`)}
                </li>
                <li>
                  <Check size={16} weight="bold" className={styles.on} />
                  {t("plans.feature.searches", { count: limits.daily.search })}
                </li>
                <li>
                  <Check size={16} weight="bold" className={styles.on} />
                  {t("plans.feature.vacancies", { count: limits.vacancies })}
                </li>
                <li>
                  <Check size={16} weight="bold" className={styles.on} />
                  {limits.shortlist === null
                    ? t("plans.feature.shortlistUnlimited")
                    : t("plans.feature.shortlist", { count: limits.shortlist })}
                </li>
                {FEATURES.map((f) => {
                  const on = limits.features.includes(f);
                  return (
                    <li key={f} className={on ? "" : styles.off}>
                      {on ? <Check size={16} weight="bold" className={styles.on} /> : <Minus size={16} />}
                      {t(`plans.feature.${f}`)}
                    </li>
                  );
                })}
              </ul>

              {plan !== "free" && !isCurrent && (
                <Button
                  variant={plan === "max" ? "primary" : "secondary"}
                  size="md"
                  className={styles.buy}
                  disabled={busy !== null || (!devMode && billing?.paymentsEnabled === false)}
                  onClick={() => buy(plan)}
                >
                  {devMode
                    ? t("plans.devActivate")
                    : RANK[plan] > RANK[current]
                      ? t("plans.buy", { plan: planName })
                      : t("plans.switch", { plan: planName })}
                </Button>
              )}
            </section>
          );
        })}

        <p className={styles.hint}>{inTelegram || devMode ? t("plans.renewHint") : t("plans.unavailable")}</p>
      </div>
    </div>
  );
}
