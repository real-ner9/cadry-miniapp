import type { ReactNode, Ref } from "react";
import { motion } from "motion/react";
import styles from "./TabBar.module.scss";

export interface TabItem {
  id: string;
  label: string;
  icon?: ReactNode;
  activeIcon?: ReactNode;
}

interface TabBarProps {
  tabs: TabItem[];
  activeTab: string;
  onTabChange: (id: string) => void;
  layoutId: string;
  className?: string;
  /**
   * Draw one underline for the whole bar, the width of a tab, and hand out its element:
   * whoever takes it moves it (the home screen's pager slides it with the finger).
   * Without it the underline belongs to the active tab and springs between tabs.
   */
  lineRef?: Ref<HTMLDivElement>;
}

export function TabBar({ tabs, activeTab, onTabChange, layoutId, className, lineRef }: TabBarProps) {
  return (
    <div className={`${styles.tabBar} ${className ?? ""}`}>
      {lineRef && <div ref={lineRef} className={styles.line} style={{ width: `${100 / tabs.length}%` }} />}
      {tabs.map((tab) => {
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            className={`${styles.tab} ${isActive ? styles.active : ""}`}
            onClick={() => onTabChange(tab.id)}
            aria-label={tab.label}
            aria-current={isActive ? "true" : undefined}
          >
            {tab.icon && (isActive && tab.activeIcon ? tab.activeIcon : tab.icon)}
            <span>{tab.label}</span>
            {isActive && !lineRef && (
              <motion.div
                className={styles.indicator}
                layoutId={layoutId}
                transition={{ type: "spring", stiffness: 400, damping: 30 }}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
