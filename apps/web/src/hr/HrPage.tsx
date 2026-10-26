import type { ReactNode } from "react";
import styles from "./Hr.module.scss";

/** Hosts a mini-app page (built for a phone) inside the workspace's content column */
export function HrPage({ children }: { children: ReactNode }) {
  return <div className={styles.embedded}>{children}</div>;
}
