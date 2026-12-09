import { useEffect } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { Check } from "@phosphor-icons/react";
import styles from "./FilterSheet.module.scss";

export interface FilterOption {
  id: string | null;
  label: string;
  badge?: number;
}

interface FilterSheetProps {
  open: boolean;
  title: string;
  options: FilterOption[];
  activeId: string | null;
  /** Picking an option also closes the sheet. */
  onSelect: (id: string | null) => void;
  onClose: () => void;
}

/** A one-choice filter in a sheet that rises from the bottom; opened by the filter button of SearchDock. */
export function FilterSheet({ open, title, options, activeId, onSelect, onClose }: FilterSheetProps) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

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
            aria-label={title}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 420, damping: 38 }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 80 || info.velocity.y > 500) onClose();
            }}
          >
            <span className={styles.grabber} />
            <h2 className={styles.title}>{title}</h2>
            <div className={styles.options}>
              {options.map((o) => {
                const active = o.id === activeId;
                return (
                  <button
                    key={o.id ?? "__all__"}
                    type="button"
                    className={`${styles.option} ${active ? styles.optionActive : ""}`}
                    aria-pressed={active}
                    onClick={() => {
                      onSelect(o.id);
                      onClose();
                    }}
                  >
                    <span className={styles.optionLabel}>{o.label}</span>
                    {o.badge != null && o.badge > 0 && <span className={styles.badge}>{o.badge}</span>}
                    <Check size={18} weight="bold" className={styles.check} />
                  </button>
                );
              })}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
