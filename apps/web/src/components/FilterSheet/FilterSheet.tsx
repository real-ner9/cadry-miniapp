import { Check } from "@phosphor-icons/react";
import { BottomSheet } from "@/components/BottomSheet/BottomSheet";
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

/** A one-choice list in a BottomSheet: the filter behind SearchDock's button, or picking one of several things. */
export function FilterSheet({ open, title, options, activeId, onSelect, onClose }: FilterSheetProps) {
  return (
    <BottomSheet open={open} onClose={onClose} title={title}>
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
    </BottomSheet>
  );
}
