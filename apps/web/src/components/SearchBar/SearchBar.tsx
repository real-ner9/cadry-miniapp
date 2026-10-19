import { useState, useEffect, useRef, type ReactNode } from "react";
import { motion, AnimatePresence } from "motion/react";
import styles from "./SearchBar.module.scss";

interface SearchBarProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  onClear?: () => void;
  loading?: boolean;
  placeholders?: string[];
  rightSlot?: ReactNode;
  aiMode?: boolean;
  aiSuggestions?: string[];
  onSuggestionClick?: (suggestion: string) => void;
  showSuggestions?: boolean;
  showClear?: boolean;
  vacancyChip?: { id: string; label: string; onRemove: () => void } | null;
  aiPlaceholder?: string;
  aiChipPlaceholder?: string;
}

const PLACEHOLDERS = [
  "Search for React developers...",
  "Find senior engineers in NYC...",
  "Looking for ML specialists...",
  "Discover full-stack talent...",
];

export function SearchBar({
  value,
  onChange,
  onSubmit,
  onClear,
  loading,
  placeholders,
  rightSlot,
  aiMode,
  aiSuggestions,
  onSuggestionClick,
  showSuggestions = false,
  showClear = false,
  vacancyChip,
  aiPlaceholder = "Describe your ideal candidate...",
  aiChipPlaceholder = "Add description...",
}: SearchBarProps) {
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const items = placeholders ?? PLACEHOLDERS;

  useEffect(() => {
    const interval = setInterval(() => {
      setPlaceholderIndex((prev) => (prev + 1) % items.length);
    }, 3000);
    return () => clearInterval(interval);
  }, [items.length]);

  useEffect(() => {
    if (aiMode && textareaRef.current) {
      textareaRef.current.focus();
    }
  }, [aiMode]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !aiMode && onSubmit) {
      onSubmit();
    }
    if (e.key === "Enter" && aiMode && !e.shiftKey && onSubmit) {
      e.preventDefault();
      onSubmit();
    }
    if (e.key === "Backspace" && aiMode && vacancyChip && !value) {
      e.preventDefault();
      vacancyChip.onRemove();
    }
  };

  if (aiMode) {
    return (
      <motion.div
        className={styles.wrapper}
        initial={{ height: 48 }}
        animate={{ height: "auto" }}
        transition={{ duration: 0.3, ease: "easeOut" }}
      >
        <div className={styles.aiContainer}>
          <motion.div
            className={styles.aiBorder}
            initial={{ "--sweep-angle": "0deg" } as any}
            animate={{ "--sweep-angle": "360deg" } as any}
            transition={{ duration: 0.8, ease: "easeOut" }}
          />

          <div className={styles.aiInner}>
            <div className={styles.aiTextareaRow}>
              <div className={styles.iconWrapper}>
                {loading ? (
                  <svg className={styles.spinner} width="20" height="20" viewBox="0 0 24 24">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" fill="none" opacity="0.25" />
                    <path fill="currentColor" d="M12 2a10 10 0 0 1 10 10h-3a7 7 0 0 0-7-7V2z" opacity="0.75" />
                  </svg>
                ) : (
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.35-4.35" />
                  </svg>
                )}
              </div>

              {vacancyChip && (
                <div className={styles.vacancyChipRow}>
                  <span className={styles.vacancyChip}>
                    {vacancyChip.label}
                    <button
                      className={styles.vacancyChipX}
                      onClick={vacancyChip.onRemove}
                      aria-label="Remove"
                    >×</button>
                  </span>
                </div>
              )}

              <textarea
                ref={textareaRef}
                className={styles.textarea}
                style={vacancyChip ? { paddingTop: 28 } : undefined}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder={vacancyChip ? aiChipPlaceholder : aiPlaceholder}
                rows={3}
              />

              {showClear && (
                <button className={styles.clearBtn} onClick={onClear} aria-label="Clear">
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              )}

              <button
                className={styles.submitBtn}
                onClick={onSubmit}
                disabled={(!value.trim() && !vacancyChip) || loading}
                aria-label="Search"
              >
                {loading ? (
                  <div className={styles.btnSpinner} />
                ) : (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="5" y1="12" x2="19" y2="12" />
                    <polyline points="12 5 19 12 12 19" />
                  </svg>
                )}
              </button>

              {rightSlot && <div className={styles.aiRightSlot}>{rightSlot}</div>}
            </div>

            <AnimatePresence>
              {showSuggestions && aiSuggestions && aiSuggestions.length > 0 && (
                <motion.div
                  className={styles.suggestions}
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.25, ease: "easeOut" }}
                >
                  <span className={styles.suggestionsLabel}>Try:</span>
                  {aiSuggestions.map((s) => (
                    <button key={s} className={styles.suggestionChip} onClick={() => onSuggestionClick?.(s)}>
                      {s}
                    </button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </motion.div>
    );
  }

  return (
    <div className={styles.wrapper}>
      <div className={styles.searchBar}>
        <div className={styles.iconWrapper}>
          {loading ? (
            <svg className={styles.spinner} width="20" height="20" viewBox="0 0 24 24">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" fill="none" opacity="0.25" />
              <path fill="currentColor" d="M12 2a10 10 0 0 1 10 10h-3a7 7 0 0 0-7-7V2z" opacity="0.75" />
            </svg>
          ) : (
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.35-4.35" />
            </svg>
          )}
        </div>
        <input
          type="text"
          className={`${styles.input} ${rightSlot ? styles.inputWithRight : ""}`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder=""
        />
        {!value && (
          <div className={`${styles.placeholder} ${rightSlot ? styles.placeholderWithRight : ""}`} key={placeholderIndex}>
            {items[placeholderIndex]}
          </div>
        )}
        {rightSlot && <div className={styles.rightSlot}>{rightSlot}</div>}
      </div>
    </div>
  );
}
