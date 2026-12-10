import { useLayoutEffect, type RefObject } from "react";

/** Where each named scroller was left, for as long as the app is open */
const kept = new Map<string, number>();

/**
 * A scroller that is found where it was left: going into a page and coming
 * back remounts the screen, and without this its list starts from the top
 * again. The place is tried for a moment after mounting, since a list may
 * need a frame or two to be as tall as it was; a touch ends the trying.
 */
export function useKeepScroll(name: string, ref: RefObject<HTMLElement | null> | null) {
  useLayoutEffect(() => {
    const el = ref?.current;
    if (!el) return;
    const want = kept.get(name) ?? 0;
    let restoring = want > 0;
    let frame = 0;
    let tries = 0;
    const attempt = () => {
      el.scrollTop = want;
      if (Math.abs(el.scrollTop - want) > 2 && tries++ < 90) frame = requestAnimationFrame(attempt);
      else restoring = false;
    };
    if (restoring) attempt();
    const stop = () => {
      restoring = false;
      cancelAnimationFrame(frame);
    };
    const onScroll = () => {
      if (!restoring) kept.set(name, el.scrollTop);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("touchstart", stop, { passive: true });
    el.addEventListener("wheel", stop, { passive: true });
    return () => {
      stop();
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("touchstart", stop);
      el.removeEventListener("wheel", stop);
    };
  }, [name, ref]);
}
