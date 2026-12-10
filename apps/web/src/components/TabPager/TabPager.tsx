import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { MobileHeader } from "@/components/MobileHeader/MobileHeader";
import { Search } from "@/pages/Search/Search";
import { Jobs } from "@/pages/Jobs/Jobs";
import { Shortlist } from "@/pages/Shortlist/Shortlist";
import { Profile } from "@/pages/Profile/Profile";
import { NAV_PATHS, isTabPath, navIndex } from "@/lib/tabNav";
import { pager, usePager, type Axis } from "@/lib/pager";
import { useAISearchStore } from "@/stores/aiSearchStore";
import { ScreenContext, type Screen } from "./scope";
import styles from "./TabPager.module.scss";

/** How far the finger goes before the drag is taken to be sideways */
const LOCK = 10;
/** Screens per millisecond: a flick this fast turns the page however short it was */
const FLICK = 0.00045;

/** A sideways drag there means something else: scrolling a row of chips, rewinding a video note, moving a caret */
function ownsSwipe(target: EventTarget | null, root: HTMLElement): boolean {
  for (let node = target as HTMLElement | null; node && node !== root; node = node.parentElement) {
    if (node.matches("input, textarea, select, [contenteditable], [role=slider], [data-no-swipe]")) return true;
    if (node.scrollWidth > node.clientWidth + 1) {
      const overflow = getComputedStyle(node).overflowX;
      if (overflow === "auto" || overflow === "scroll") return true;
    }
  }
  return false;
}

/** One tab screen: its own header, its own scroll. The home screen lays out its two tabs itself. */
const Pane = memo(function Pane({ name, scroll, children }: { name: string; scroll: boolean; children: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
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
 * finds it as it was left. The home screen has a pager of its own inside for
 * its two tabs; a drag there moves only what is under the tabs, and at its
 * last tab it moves on to the next screen.
 *
 * This is the element of the routes "/", "/jobs", "/shortlist" and "/profile".
 * The address follows the pager (it is rewritten when movement comes to rest)
 * and the pager follows the router (a link, the back button). Movement itself
 * is in lib/pager and never goes through React.
 */
export function TabPager() {
  const { key: routeKey } = useLocation();
  const mode = useAISearchStore((s) => s.mode);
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
    pager.jump({ o: Math.max(0, navIndex(window.location.pathname)), h: useAISearchStore.getState().mode === "people" ? 1 : 0 });
    pager.register("strip", stripRef.current);
    pager.register("root", rootRef.current);
    pager.onRest((at) => {
      const search = useAISearchStore.getState();
      const mode = at.h === 1 ? "people" : "ai";
      if (search.mode !== mode) search.setMode(mode);
      // The address follows without going through the router: a navigation re-renders every screen, and
      // which one is shown is the pager's business anyway. The router hears of it the next time it navigates
      const path = NAV_PATHS[at.o];
      if (isTabPath(window.location.pathname) && window.location.pathname !== path) {
        window.history.replaceState(window.history.state, "", path);
      }
    });
    const onResize = () => pager.resize();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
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
    if (pager.target().o !== want) pager.jump({ o: want });
  }, [routeKey]);
  // The home tab was set from outside (a link with ?tab=)
  useLayoutEffect(() => {
    if (pager.busy()) return;
    const want = mode === "people" ? 1 : 0;
    if (pager.target().h !== want) pager.jump({ h: want });
  }, [mode]);

  // The gesture: a finger dragging sideways moves the home tabs or the screens
  useEffect(() => {
    const root = rootRef.current!;
    let touch: { x: number; y: number; axis: Axis | null; base: number; from: number; lastX: number; lastAt: number; speed: number } | null = null;

    const onStart = (e: TouchEvent) => {
      touch = null;
      if (e.touches.length !== 1 || ownsSwipe(e.target, root)) return;
      const t = e.touches[0];
      touch = { x: t.clientX, y: t.clientY, axis: null, base: 0, from: 0, lastX: t.clientX, lastAt: e.timeStamp, speed: 0 };
    };

    const onMove = (e: TouchEvent) => {
      if (!touch) return;
      if (e.touches.length !== 1) return onEnd();
      const t = e.touches[0];
      const dx = t.clientX - touch.x;
      const dy = t.clientY - touch.y;
      if (!touch.axis) {
        // Up or down first: it is a scroll. Text being selected is not a swipe either
        if (Math.abs(dy) > LOCK && Math.abs(dy) >= Math.abs(dx)) return void (touch = null);
        if (Math.abs(dx) < LOCK || Math.abs(dx) < Math.abs(dy) * 1.2) return;
        if (window.getSelection()?.toString()) return void (touch = null);
        const at = pager.position();
        // On the home screen its own tabs turn first; past the last of them the screens do
        const onHome = at.o < 0.02;
        touch.axis = onHome && (dx > 0 || at.h < 0.98) ? "h" : "o";
        touch.base = at[touch.axis];
        // Caught mid-flight, the screen it was flying to is the one this drag starts from
        touch.from = pager.target()[touch.axis];
        // The drag counts from where it was recognised, so the screen does not jump by the first few pixels
        touch.x = t.clientX;
        pager.grab(touch.axis);
      }
      if (e.cancelable) e.preventDefault();
      const dt = e.timeStamp - touch.lastAt;
      if (dt > 0) {
        // Smoothed, so one odd sample at the lift does not decide the flick
        const now = (t.clientX - touch.lastX) / dt;
        touch.speed = touch.speed * 0.4 + now * 0.6;
        touch.lastX = t.clientX;
        touch.lastAt = e.timeStamp;
      }
      pager.drag(touch.axis, touch.base - (t.clientX - touch.x) / pager.width());
    };

    const onEnd = (e?: TouchEvent) => {
      const t = touch;
      touch = null;
      if (!t?.axis) return;
      const at = pager.heldAt();
      // A finger that stopped before lifting is not flicking
      const stale = e ? e.timeStamp - t.lastAt > 90 : true;
      const speed = stale ? 0 : -t.speed / pager.width();
      // A flick turns the page however short, but not a twitch of a few pixels
      const flick = Math.abs(at - t.base) > 0.06 ? speed : 0;
      const to = flick > FLICK ? Math.floor(at + 0.5) + 1 : flick < -FLICK ? Math.ceil(at - 0.5) - 1 : Math.round(at);
      // One screen per swipe: no further than the neighbour of the one the drag began from
      const next = Math.min(t.from + 1, Math.max(t.from - 1, to));
      pager.release(t.axis, next, speed * 1000);
    };
    const onCancel = () => onEnd();

    root.addEventListener("touchstart", onStart, { passive: true });
    root.addEventListener("touchmove", onMove, { passive: false });
    root.addEventListener("touchend", onEnd, { passive: true });
    root.addEventListener("touchcancel", onCancel, { passive: true });
    return () => {
      root.removeEventListener("touchstart", onStart);
      root.removeEventListener("touchmove", onMove);
      root.removeEventListener("touchend", onEnd);
      root.removeEventListener("touchcancel", onCancel);
    };
  }, []);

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
