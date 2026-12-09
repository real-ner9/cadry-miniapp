import { useLayoutEffect, useRef, useState } from "react";
import { ArrowUp, Faders, MagnifyingGlass, X } from "@phosphor-icons/react";
import styles from "./SearchDock.module.scss";

interface SearchDockProps {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** With a submit handler the field sends on Enter and shows a send button; without one it filters as you type. */
  onSubmit?: () => void;
  canSubmit?: boolean;
  onClear?: () => void;
  showClear?: boolean;
  clearLabel: string;
  submitLabel?: string;
  /**
   * A filter button on the right of the field (it opens the page's FilterSheet).
   * While a filter is on, `active` is its value, shown as a removable tag in the field.
   */
  filter?: { label: string; active: string | null; onOpen: () => void; onReset: () => void; resetLabel: string };
}

const MAX_FIELD_HEIGHT = 132;

/**
 * The search field docked above the tab bar, where the thumb is. It is fixed,
 * so it also renders a spacer of its own height for the page to scroll past.
 */
export function SearchDock({
  value,
  onChange,
  placeholder,
  onSubmit,
  canSubmit = true,
  onClear,
  showClear,
  clearLabel,
  submitLabel,
  filter,
}: SearchDockProps) {
  const dockRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const [height, setHeight] = useState(0);

  useLayoutEffect(() => {
    const el = dockRef.current;
    if (!el) return;
    const update = () => setHeight(el.offsetHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The field grows with the text up to a few lines, then scrolls
  useLayoutEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_FIELD_HEIGHT)}px`;
  }, [value, placeholder]);

  const clearVisible = showClear ?? !!value;
  const clear = () => {
    if (onClear) onClear();
    else onChange("");
    fieldRef.current?.focus();
  };

  return (
    <>
      <div style={{ height }} aria-hidden />
      <div ref={dockRef} className={styles.dock}>
        <div className={styles.field}>
          {filter?.active && (
            <div className={styles.tags}>
              <span className={styles.tag}>
                <span className={styles.tagLabel}>{filter.active}</span>
                <button type="button" className={styles.tagX} onClick={filter.onReset} aria-label={filter.resetLabel}>
                  <X size={11} weight="bold" />
                </button>
              </span>
            </div>
          )}
          <div className={styles.row}>
            <span className={styles.icon}>
              <MagnifyingGlass size={20} />
            </span>
            <textarea
              ref={fieldRef}
              className={styles.input}
              rows={1}
              value={value}
              placeholder={placeholder}
              enterKeyHint={onSubmit ? "send" : "search"}
              onChange={(e) => onChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || e.shiftKey) return;
                e.preventDefault();
                if (onSubmit) {
                  if (canSubmit) onSubmit();
                } else {
                  e.currentTarget.blur();
                }
              }}
            />
            {clearVisible && (
              <button type="button" className={styles.clear} onClick={clear} aria-label={clearLabel}>
                <X size={14} weight="bold" />
              </button>
            )}
            {filter && (
              <button
                type="button"
                className={`${styles.filter} ${filter.active ? styles.filterActive : ""}`}
                onClick={filter.onOpen}
                aria-label={filter.label}
              >
                <Faders size={20} />
              </button>
            )}
            {onSubmit && (
              <button type="button" className={styles.send} onClick={onSubmit} disabled={!canSubmit} aria-label={submitLabel}>
                <ArrowUp size={18} weight="bold" />
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
