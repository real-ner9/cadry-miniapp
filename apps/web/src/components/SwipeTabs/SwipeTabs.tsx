import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createSlider, type Slider } from "@/lib/slider";
import { attachSwipe } from "@/lib/swipe";
import { useKeepScroll } from "@/hooks/useKeepScroll";
import { ScreenContext, type Screen } from "@/components/TabPager/scope";
import styles from "./SwipeTabs.module.scss";

export interface SwipeTab {
  id: string;
  label: string;
  icon?: ReactNode;
  /** Shown instead of `icon` on the open tab (a filled version); the two cross-fade as the tab slides */
  activeIcon?: ReactNode;
  /** The tab's page. Every tab stays mounted and scrolls by itself */
  content: ReactNode;
}

interface SwipeTabsProps {
  tabs: SwipeTab[];
  /** The open tab's id */
  active: string;
  /** Called when a swipe or a tap has come to rest on another tab */
  onChange: (id: string) => void;
  /** Where the bar and the panels go: `<SwipeTabs.Bar />` and `<SwipeTabs.Panels />` anywhere inside */
  children: ReactNode;
}

interface Shared {
  tabs: SwipeTab[];
  /** The tab on display as of the last rest */
  shown: number;
  slider: Slider;
  setBar: (node: HTMLDivElement | null) => void;
  setStrip: (node: HTMLDivElement | null) => void;
}
const SwipeTabsContext = createContext<Shared | null>(null);
const useShared = () => {
  const shared = useContext(SwipeTabsContext);
  if (!shared) throw new Error("SwipeTabs.Bar and SwipeTabs.Panels go inside <SwipeTabs>");
  return shared;
};

/**
 * Tabs whose pages sit side by side and slide under the bar: drag sideways and
 * the next page comes with the finger, the underline travels with it and the
 * labels' highlight flows from one tab to the other; a tap on a tab slides
 * there too. The bar and the panels are separate parts so the bar can sit in
 * a page header and the panels fill the screen under it:
 *
 *   <SwipeTabs tabs={tabs} active={tab} onChange={setTab}>
 *     <PageHeader center={<SwipeTabs.Bar />} />
 *     <SwipeTabs.Panels />
 *   </SwipeTabs>
 *
 * Movement is a Slider (lib/slider) writing to the DOM; React re-renders only
 * when it has come to rest. Inside another pager (the tab screens') a drag
 * past the last tab is left to that pager (lib/swipe).
 */
export function SwipeTabs({ tabs, active, onChange, children }: SwipeTabsProps) {
  const count = tabs.length;
  const activeIndex = Math.max(0, tabs.findIndex((t) => t.id === active));
  const [shown, setShown] = useState(activeIndex);
  const parts = useRef<{ bar: HTMLDivElement | null; strip: HTMLDivElement | null }>({ bar: null, strip: null });
  const live = useRef({ tabs, onChange, active });
  live.current = { tabs, onChange, active };

  const slider = useMemo(() => {
    const made: Slider = createSlider(
        count - 1,
        (pos) => {
          const { bar, strip } = parts.current;
          if (strip) {
            strip.style.transform = `translate3d(${(-pos * 100) / count}%, 0, 0)`;
            // The tab it is heading to takes touches from the moment it sets off; React says the same at rest
            const target = made.target();
            if (strip.dataset.aimed !== String(target)) {
              strip.dataset.aimed = String(target);
              for (let i = 0; i < strip.children.length; i++) {
                const panel = strip.children[i] as HTMLElement;
                panel.inert = i !== target;
                if (i === target) panel.removeAttribute("aria-hidden");
                else panel.setAttribute("aria-hidden", "true");
              }
            }
          }
          if (!bar) return;
          const within = Math.min(count - 1, Math.max(0, pos));
          // Where the underline is, and how much of the highlight each tab has: the styles do the rest
          bar.style.setProperty("--at", String(within));
          for (let i = 0; i < bar.children.length; i++) {
            const tab = bar.children[i] as HTMLElement;
            if (tab.dataset.tab !== undefined) tab.style.setProperty("--on", String(Math.max(0, 1 - Math.abs(within - Number(tab.dataset.tab)))));
          }
        },
        (index) => {
          setShown(index);
          const tab = live.current.tabs[index];
          if (tab && tab.id !== live.current.active) live.current.onChange(tab.id);
        },
      );
    return made;
  }, [count]);
  useEffect(() => () => slider.destroy(), [slider]);

  // `active` was changed from outside (a link, a restored state): show it, unless this is the slider's own doing
  useLayoutEffect(() => {
    if (slider.busy() || slider.target() === activeIndex) return;
    slider.jump(activeIndex);
    setShown(activeIndex);
  }, [activeIndex, slider]);

  const shared = useMemo<Shared>(
    () => ({
      tabs,
      shown,
      slider,
      setBar: (node) => {
        parts.current.bar = node;
        if (node) slider.refresh();
      },
      setStrip: (node) => {
        parts.current.strip = node;
        if (node) slider.refresh();
      },
    }),
    [tabs, shown, slider],
  );

  return <SwipeTabsContext.Provider value={shared}>{children}</SwipeTabsContext.Provider>;
}

/** The row of tabs with the underline. */
function Bar({ className }: { className?: string }) {
  const { tabs, shown, slider, setBar } = useShared();
  return (
    <div ref={setBar} className={`${styles.bar} ${className ?? ""}`} role="tablist" style={{ "--count": tabs.length } as React.CSSProperties}>
      {tabs.map((tab, i) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          className={styles.tab}
          data-tab={i}
          aria-label={tab.label}
          aria-selected={i === shown}
          aria-current={i === shown ? "true" : undefined}
          onClick={() => slider.go(i)}
        >
          {tab.icon && (
            <span className={styles.icon}>
              <span className={styles.iconOff}>{tab.icon}</span>
              <span className={styles.iconOn}>{tab.activeIcon ?? tab.icon}</span>
            </span>
          )}
          <span>{tab.label}</span>
        </button>
      ))}
      <span className={styles.line} aria-hidden="true" />
    </div>
  );
}

/**
 * One tab's page: it scrolls by itself, and what is inside sees it as its
 * screen. The outer box is what `position: fixed` inside holds on to, so a
 * tab can have its own pinned parts (a search field at the bottom) that slide
 * with it instead of being shared and switched.
 */
function Panel({ name, active, width, children }: { name: string; active: boolean; width: string; children: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  useKeepScroll(name, scroller);
  const screen = useMemo<Screen>(() => ({ header: name, scroller }), [name]);
  return (
    <div className={styles.panel} style={{ flexBasis: width, width }} role="tabpanel" data-active={active ? "" : undefined} inert={!active} aria-hidden={!active || undefined}>
      <div ref={scroller} className={styles.scroller} data-pane-scroller="">
        <ScreenContext.Provider value={screen}>{children}</ScreenContext.Provider>
      </div>
    </div>
  );
}

/** The pages, side by side; takes all the room its parent gives it. */
function Panels({ className }: { className?: string }) {
  const { tabs, shown, slider, setStrip } = useShared();
  const viewport = useRef<HTMLDivElement>(null);
  const max = tabs.length - 1;
  useEffect(() => {
    if (!viewport.current) return;
    // Out of tabs in that direction: the drag belongs to whatever pager this one sits in. Judged by the tab it
    // is heading to, not where it is this instant: a second swipe made while the first is still landing goes on
    return attachSwipe(viewport.current, slider, max, (direction) => (direction > 0 ? slider.target() < max : slider.target() > 0));
  }, [slider, max]);
  const width = `${100 / tabs.length}%`;
  return (
    <div ref={viewport} className={`${styles.viewport} ${className ?? ""}`}>
      <div ref={setStrip} className={styles.strip} style={{ width: `${tabs.length * 100}%` }}>
        {tabs.map((tab, i) => (
          <Panel key={tab.id} name={`tab-${tab.id}`} active={i === shown} width={width}>
            {tab.content}
          </Panel>
        ))}
      </div>
    </div>
  );
}

SwipeTabs.Bar = Bar;
SwipeTabs.Panels = Panels;
