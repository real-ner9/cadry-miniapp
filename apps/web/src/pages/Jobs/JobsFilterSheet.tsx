import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useDragControls } from "motion/react";
import { useTranslation } from "react-i18next";
import { VACANCY_FORMATS, VACANCY_GRADES } from "@cadry/types";
import type { VacancyType } from "@cadry/types";
import { LocationInput } from "@/components/LocationInput/LocationInput";
import { ToggleSwitch } from "@/components/ToggleSwitch/ToggleSwitch";
import { money } from "@/lib/salary";
import { NO_FILTERS, countFilters, type VacancyFilters } from "@/hooks/useVacancySearch";
import styles from "./JobsFilterSheet.module.scss";

const TYPES: VacancyType[] = ["fulltime", "parttime", "contract", "freelance"];
// Round steps people think in: roubles for a Russian interface, dollars otherwise
const SALARY_STEPS = { RUB: [100_000, 200_000, 300_000, 500_000], USD: [1000, 2000, 3000, 5000] } as const;

interface JobsFilterSheetProps {
  open: boolean;
  value: VacancyFilters;
  onApply: (filters: VacancyFilters) => void;
  onClose: () => void;
}

const toggle = <T,>(list: T[], item: T) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

/**
 * The jobs filters: pay, work format, level, employment type and city. Nothing
 * is applied until "Show", so several can be set in one go.
 */
export function JobsFilterSheet({ open, value, onApply, onClose }: JobsFilterSheetProps) {
  const { t, i18n } = useTranslation();
  const [draft, setDraft] = useState(value);
  const drag = useDragControls();
  const currency = i18n.language.startsWith("ru") ? "RUB" : "USD";

  useEffect(() => {
    if (!open) return;
    setDraft(value);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
    // The sheet takes the filters as they are when it opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose]);

  const set = (patch: Partial<VacancyFilters>) => setDraft((d) => ({ ...d, ...patch }));
  const chip = (key: string, label: string, on: boolean, onClick: () => void) => (
    <button key={key} type="button" className={`${styles.chip} ${on ? styles.chipOn : ""}`} aria-pressed={on} onClick={onClick}>
      {label}
    </button>
  );

  return createPortal(
    <AnimatePresence>
      {open && (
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
            aria-label={t("common.filters")}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 420, damping: 38 }}
            drag="y"
            dragControls={drag}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 80 || info.velocity.y > 500) onClose();
            }}
          >
            {/* Only the top of the sheet drags it down, so the list inside scrolls freely */}
            <div className={styles.handle} onPointerDown={(e) => drag.start(e)}>
              <span className={styles.grabber} />
              <h2 className={styles.title}>{t("common.filters")}</h2>
            </div>

            <div className={styles.body}>
              <section className={styles.group}>
                <h3 className={styles.groupTitle}>{t("jobs.filter.salary")}</h3>
                <div className={styles.chips}>
                  {chip("any", t("jobs.filter.anySalary"), draft.salaryMin === 0, () => set({ salaryMin: 0 }))}
                  {SALARY_STEPS[currency].map((step) =>
                    chip(
                      String(step),
                      t("jobs.salaryFromValue", { value: money(step, currency) }),
                      draft.salaryMin === step && draft.salaryCurrency === currency,
                      () => set({ salaryMin: step, salaryCurrency: currency }),
                    ),
                  )}
                </div>
                <ToggleSwitch label={t("jobs.filter.withSalary")} checked={draft.withSalary} onChange={(withSalary) => set({ withSalary })} />
              </section>

              <section className={styles.group}>
                <h3 className={styles.groupTitle}>{t("jobs.filter.format")}</h3>
                <div className={styles.chips}>
                  {VACANCY_FORMATS.map((f) => chip(f, t(`jobs.format.${f}`), draft.formats.includes(f), () => set({ formats: toggle(draft.formats, f) })))}
                </div>
              </section>

              <section className={styles.group}>
                <h3 className={styles.groupTitle}>{t("jobs.filter.grade")}</h3>
                <div className={styles.chips}>
                  {VACANCY_GRADES.map((g) => chip(g, t(`jobs.grade.${g}`), draft.grades.includes(g), () => set({ grades: toggle(draft.grades, g) })))}
                </div>
              </section>

              <section className={styles.group}>
                <h3 className={styles.groupTitle}>{t("jobs.typeTitle")}</h3>
                <div className={styles.chips}>
                  {TYPES.map((v) => chip(v, t(`jobs.${v}`), draft.types.includes(v), () => set({ types: toggle(draft.types, v) })))}
                </div>
              </section>

              <section className={styles.group}>
                <h3 className={styles.groupTitle}>{t("jobs.filter.city")}</h3>
                <LocationInput
                  value={draft.location}
                  onChange={(location) => set({ location })}
                  placeholder={t("jobs.filter.cityPlaceholder")}
                  aria-label={t("jobs.filter.city")}
                  inputClassName={styles.input}
                  fill="city"
                  dropUp
                  maxLength={60}
                />
              </section>
            </div>

            <div className={styles.footer}>
              <button type="button" className={styles.reset} onClick={() => setDraft(NO_FILTERS)} disabled={countFilters(draft) === 0}>
                {t("jobs.filter.reset")}
              </button>
              <button
                type="button"
                className={styles.apply}
                onClick={() => {
                  onApply({ ...draft, location: draft.location.trim() });
                  onClose();
                }}
              >
                {t("jobs.filter.show")}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
