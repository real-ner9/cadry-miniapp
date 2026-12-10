import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { MobileHeader } from "@/components/MobileHeader/MobileHeader";
import { Search } from "@/pages/Search/Search";
import { Jobs } from "@/pages/Jobs/Jobs";
import { Shortlist } from "@/pages/Shortlist/Shortlist";
import { Profile } from "@/pages/Profile/Profile";
import { NAV_PATHS, isTabPath, navIndex } from "@/lib/tabNav";
import { pager, usePager } from "@/lib/pager";
import { attachSwipe } from "@/lib/swipe";
import { useKeepScroll } from "@/hooks/useKeepScroll";
import { ScreenContext, type Screen } from "./scope";
import styles from "./TabPager.module.scss";

/** One tab screen: its own header, its own scroll. The home screen lays out its two tabs itself. */
const Pane = memo(function Pane({ name, scroll, children }: { name: string; scroll: boolean; children: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  // Back from a vacancy or a profile, the list is where it was left
  useKeepScroll(`pane-${name}`, scroll ? scroller : null);
  const screen = useMemo<Screen>(() => ({ header: name, scroller: scroll ? scroller : null }), [name, scroll]);
  return (
    <ScreenContext.Provider value={screen}>
      <MobileHeader />
      {scroll ? (
        <div ref={scroller} className={styles.scroller} data-pane-scroller="">
          {children}
        </div>
      ) : (
        children
      )}
    </ScreenContext.Provider>
  );
});

const PANES = [
  { name: "home", scroll: false, element: <Search /> },
  { name: "jobs", scroll: true, element: <Jobs /> },
  { name: "shortlist", scroll: true, element: <Shortlist /> },
  { name: "profile", scroll: true, element: <Profile /> },
];

/**
 * The tab bar's four screens as one pager, the way a native app keeps its
 * tabs: all of them mounted side by side, so a sideways drag shows the next
 * one under the finger at once, with its content, and coming back to a tab
 * finds it as it was left. The home screen has tabs of its own inside
 * (SwipeTabs); a drag there moves only what is under them, and at the last
 * of them it moves on to the next screen.
 *
 * This is the element of the routes "/", "/jobs", "/shortlist" and "/profile".
 * The address follows the pager (it is rewritten when movement comes to rest)
 * and the pager follows the router (a link, the back button). Movement itself
 * is in lib/pager and never goes through React.
 */
export function TabPager() {
  const { key: routeKey } = useLocation();
  const rootRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const pane = usePager((s) => s.pane);

  // The screen asked for is drawn first; the rest follow a moment later so they don't hold up the first paint
  const [all, setAll] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setAll(true), 120);
    return () => clearTimeout(timer);
  }, []);

  useLayoutEffect(() => {
    pager.jump(Math.max(0, navIndex(window.location.pathname)));
    pager.register("strip", stripRef.current);
    pager.register("root", rootRef.current);
    pager.onRest((pane) => {
      // The address follows without going through the router: a navigation re-renders every screen, and
      // which one is shown is the pager's business anyway. The router hears of it the next time it navigates
      const path = NAV_PATHS[pane];
      if (isTabPath(window.location.pathname) && window.location.pathname !== path) {
        window.history.replaceState(window.history.state, "", path);
      }
    });
    return () => {
      pager.onRest(null);
      pager.register("strip", null);
      pager.register("root", null);
    };
  }, []);

  // The router went somewhere (a link, the back button): show that screen. The address in the window is the
  // truth here, the router's own may be behind (see onRest). Never while the pager itself is moving
  useLayoutEffect(() => {
    if (pager.busy()) return;
    const want = Math.max(0, navIndex(window.location.pathname));
    if (pager.target() !== want) pager.jump(want);
  }, [routeKey]);

  // A finger dragged sideways moves the screens; on the home screen its own tabs take the drag first (lib/swipe)
  useEffect(() => attachSwipe(rootRef.current!, pager.slider, pager.max), []);

  return (
    <div ref={rootRef} className={styles.pager} data-tab-pager="">
      <div ref={stripRef} className={styles.strip}>
        {PANES.map((p, i) => (
          <section key={p.name} className={styles.pane} data-pane={p.name} data-active={i === pane ? "" : undefined} inert={i !== pane} aria-hidden={i !== pane || undefined}>
            {(all || i === pane) && (
              <Pane name={p.name} scroll={p.scroll}>
                {p.element}
              </Pane>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
