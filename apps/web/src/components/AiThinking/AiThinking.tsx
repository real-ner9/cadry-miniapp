import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import styles from "./AiThinking.module.scss";

interface AiThinkingProps {
  title: string;
  hint?: string;
  /** Lines that replace the title one after another while the wait goes on; the last one stays. */
  steps?: string[];
  /** Take the free height of the parent and sit in its middle. */
  fill?: boolean;
}

const STEP_MS = 2200;

/** Waiting state for AI calls that take several seconds: a turning spark and a line of text with a light running over it. */
export function AiThinking({ title, hint, steps, fill }: AiThinkingProps) {
  const [step, setStep] = useState(0);
  const count = steps?.length ?? 0;

  useEffect(() => {
    if (count < 2) return;
    const id = setInterval(() => setStep((s) => Math.min(s + 1, count - 1)), STEP_MS);
    return () => clearInterval(id);
  }, [count]);

  const line = steps?.[step] ?? title;

  return (
    <div className={`${styles.wrap} ${fill ? styles.fill : ""}`} role="status" aria-live="polite">
      <div className={styles.spark} aria-hidden>
        <span className={styles.glow} />
        <svg className={styles.star} viewBox="0 0 24 24" width="40" height="40">
          <path d="M12 0C12.8 7 17 11.2 24 12C17 12.8 12.8 17 12 24C11.2 17 7 12.8 0 12C7 11.2 11.2 7 12 0Z" fill="currentColor" />
        </svg>
        <svg className={`${styles.star} ${styles.small}`} viewBox="0 0 24 24" width="14" height="14">
          <path d="M12 0C12.8 7 17 11.2 24 12C17 12.8 12.8 17 12 24C11.2 17 7 12.8 0 12C7 11.2 11.2 7 12 0Z" fill="currentColor" />
        </svg>
      </div>
      <div className={styles.lineBox}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={line}
            className={styles.title}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.25 }}
          >
            {line}
          </motion.span>
        </AnimatePresence>
      </div>
      {hint && <span className={styles.hint}>{hint}</span>}
    </div>
  );
}
