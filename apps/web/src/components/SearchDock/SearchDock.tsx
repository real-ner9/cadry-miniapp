import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, MagnifyingGlass, X } from "@phosphor-icons/react";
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
  /** Sits inside the field on the left, instead of the magnifier (a mode switch). */
  leading?: ReactNode;
  /** A row above the field: filter chips. Scrolls sideways. */
  above?: ReactNode;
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
  leading,
  above,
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
        <div className={styles.inner}>
          {above && <div className={styles.above}>{above}</div>}
          <div className={styles.field}>
            {leading ?? (
              <span className={styles.icon}>
                <MagnifyingGlass size={20} />
              </span>
            )}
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
