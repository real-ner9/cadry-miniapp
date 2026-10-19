import { type ReactNode, type ReactElement, type CSSProperties, Children, useMemo } from "react";
import { motion } from "motion/react";
import { TabBar, type TabItem } from "@/components/TabBar/TabBar";
import { useSwipeTabs } from "@/hooks/useSwipeTabs";
import styles from "./SwipeTabs.module.scss";

interface SwipeTabsProps {
  tabs: TabItem[];
  activeTab: string;
  onTabChange: (id: string) => void;
  layoutId: string;
  tabBarClassName?: string;
  /** Disable swipe gestures (tabs still switchable by tap). */
  swipeEnabled?: boolean;
  children: ReactNode;
  renderTabBar?: (props: {
    tabs: TabItem[];
    activeTab: string;
    onTabChange: (id: string) => void;
  }) => ReactNode;
}

export function SwipeTabs({
  tabs,
  activeTab,
  onTabChange,
  layoutId,
  tabBarClassName,
  swipeEnabled = true,
  children,
  renderTabBar,
}: SwipeTabsProps) {
  const tabIds = useMemo(() => tabs.map((t) => t.id), [tabs]);

  const { handlers, stripX, viewportRef, commitTab } = useSwipeTabs({
    tabs: tabIds,
    activeTab,
    onTabChange,
  });

  const panelMap = useMemo(() => {
    const map = new Map<string, ReactNode>();
    Children.forEach(children, (child) => {
      if (child && typeof child === "object" && "props" in child) {
        const el = child as ReactElement<{ id: string; children: ReactNode }>;
        if (el.props.id) {
          map.set(el.props.id, el.props.children);
        }
      }
    });
    return map;
  }, [children]);

  return (
    <>
      <div className={styles.fullWidth}>
        {renderTabBar ? (
          renderTabBar({ tabs, activeTab, onTabChange: commitTab })
        ) : (
          <TabBar
            tabs={tabs}
            activeTab={activeTab}
            onTabChange={commitTab}
            layoutId={layoutId}
            className={tabBarClassName}
          />
        )}
      </div>
      <div className={styles.viewport} ref={viewportRef} {...(swipeEnabled ? handlers : {})}>
        <motion.div className={styles.strip} style={{ x: stripX }}>
          {tabs.map((tab, index) => (
            <div
              key={tab.id}
              // Only the active panel is in flex-flow (position: relative).
              // The others are absolute-positioned at their x offsets via
              // --panel-index. This way strip's height is driven solely by
              // the active panel — so a short "posts" tab doesn't inherit
              // the height of a taller "reels" tab.
              className={`${styles.panel} ${tab.id === activeTab ? styles.panelActive : ""}`}
              style={{ "--panel-index": index } as CSSProperties}
            >
              {panelMap.get(tab.id)}
            </div>
          ))}
        </motion.div>
      </div>
    </>
  );
}
