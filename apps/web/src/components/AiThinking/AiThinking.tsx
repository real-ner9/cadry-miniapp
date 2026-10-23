import { Sparkle } from "@phosphor-icons/react";
import styles from "./AiThinking.module.scss";

/** Waiting state for AI calls that take several seconds. */
export function AiThinking({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className={styles.wrap} role="status" aria-live="polite">
      <Sparkle size={28} weight="fill" className={styles.icon} />
      <span className={styles.title}>{title}</span>
      {hint && <span className={styles.hint}>{hint}</span>}
      <div className={styles.bar}>
        <div className={styles.fill} />
      </div>
    </div>
  );
}
