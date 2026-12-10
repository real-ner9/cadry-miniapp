import { useState, useEffect, useRef } from "react";
import { useScreen } from "@/components/TabPager/scope";

/**
 * Returns `true` when the header should be hidden.
 *
 * **Default mode** (`topOnly = false`):
 *   Hidden when scrolling down past `minScroll`, visible on scroll-up.
 *
 * **Top-only mode** (`topOnly = true`):
 *   Hidden whenever `scrollY > threshold`, visible only at the very top.
 *   Useful for pages (e.g. AI Search) where the header should disappear
 *   on scroll and only reappear when the user scrolls all the way back.
 *
 * Uses requestAnimationFrame throttling and a small delta threshold so
 * small jitter (e.g. iOS rubber-band) doesn't toggle visibility.
 */
export function useHideOnScroll(minScroll = 80, delta = 6, topOnly = false) {
  const [hidden, setHidden] = useState(false);
  const lastY = useRef(0);
  const ticking = useRef(false);
  // A tab screen scrolls inside its own pane, any other page scrolls the window
  const scroller = useScreen().scroller;

  useEffect(() => {
    const onScroll = () => {
      if (ticking.current) return;
      ticking.current = true;
      requestAnimationFrame(() => {
        const y = scroller ? (scroller.current?.scrollTop ?? 0) : window.scrollY;

        if (topOnly) {
          // Only show when scrolled to the very top
          setHidden(y > 10);
        } else {
          if (y < minScroll) {
            setHidden(false);
            lastY.current = y;
          } else if (Math.abs(y - lastY.current) > delta) {
            setHidden(y > lastY.current);
            lastY.current = y;
          }
        }

        ticking.current = false;
      });
    };
    const source: HTMLElement | Window = scroller?.current ?? window;
    source.addEventListener("scroll", onScroll, { passive: true });
    return () => source.removeEventListener("scroll", onScroll);
  }, [minScroll, delta, topOnly, scroller]);

  return hidden;
}
