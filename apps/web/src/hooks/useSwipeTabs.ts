import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useMotionValue, animate } from "motion/react";

interface UseSwipeTabsOptions {
  tabs: string[];
  activeTab: string;
  onTabChange: (id: string) => void;
}

const DIR_LOCK = 10;
const EASE: [number, number, number, number] = [0.32, 0.72, 0, 1];

function hasHorizontalScroller(el: HTMLElement | null, root: HTMLElement | null): boolean {
  let node = el;
  while (node && node !== root) {
    const style = getComputedStyle(node);
    if (
      (style.overflowX === "auto" || style.overflowX === "scroll") &&
      node.scrollWidth > node.clientWidth
    ) return true;
    node = node.parentElement;
  }
  return false;
}

export function useSwipeTabs({ tabs, activeTab, onTabChange }: UseSwipeTabsOptions) {
  const stripX = useMotionValue(0);
  const viewportRef = useRef<HTMLDivElement>(null);
  const widthRef = useRef(0);
  const mountedRef = useRef(false);

  // `activeTab` is the single source of truth — the parent keeps it as
  // local state and mirrors to the URL, so updates are synchronous and
  // there's no lag to compensate for with optimistic local state.
  const activeIndex = tabs.indexOf(activeTab);
  const activeIndexRef = useRef(activeIndex);
  activeIndexRef.current = activeIndex;

  const touchRef = useRef({
    startX: 0,
    startY: 0,
    startTime: 0,
    baseStripX: 0,
    pending: false,
    active: false,
    cancelled: false,
  });

  // Animate strip to match the currently active tab.
  // Fires on mount, tap changes, and swipe commits.
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    widthRef.current = el.clientWidth;
    const target = -activeIndex * widthRef.current;

    if (!mountedRef.current) {
      mountedRef.current = true;
      stripX.jump(target);
      return;
    }

    const distance = Math.abs(stripX.get() - target);
    if (distance < 1) {
      stripX.jump(target);
      return;
    }

    stripX.stop();
    const duration = Math.max(0.08, Math.min(0.25, (distance / widthRef.current) * 0.25));
    animate(stripX, target, { type: "tween", duration, ease: EASE });
  }, [activeIndex, stripX]);

  useEffect(() => {
    const handleResize = () => {
      const el = viewportRef.current;
      if (!el) return;
      widthRef.current = el.clientWidth;
      stripX.jump(-activeIndexRef.current * el.clientWidth);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [stripX]);

  /** Commit a tab change (used by both swipe and tap). */
  const commitTab = useCallback((id: string) => {
    onTabChange(id);
  }, [onTabChange]);

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    if (hasHorizontalScroller(e.target as HTMLElement, viewportRef.current)) {
      touchRef.current.cancelled = true;
      return;
    }

    const el = viewportRef.current;
    if (el) widthRef.current = el.clientWidth;
    stripX.stop();

    const t = e.touches[0];
    touchRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      startTime: Date.now(),
      baseStripX: stripX.get(),
      pending: true,
      active: false,
      cancelled: false,
    };
  }, [stripX]);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    const ref = touchRef.current;
    if (ref.cancelled || (!ref.pending && !ref.active)) return;

    const t = e.touches[0];
    const deltaX = t.clientX - ref.startX;
    const deltaY = t.clientY - ref.startY;

    if (ref.pending) {
      if (Math.abs(deltaY) > DIR_LOCK) {
        ref.pending = false;
        return;
      }
      if (Math.abs(deltaX) > DIR_LOCK) {
        const w = widthRef.current;
        const baseIdx = w > 0 ? Math.round(-ref.baseStripX / w) : 0;
        const swipingLeft = deltaX < 0;
        if ((swipingLeft && baseIdx >= tabs.length - 1) || (!swipingLeft && baseIdx <= 0)) {
          ref.pending = false;
          return;
        }
        ref.pending = false;
        ref.active = true;
        e.stopPropagation();
      }
      return;
    }

    if (ref.active) {
      e.stopPropagation();
      const w = widthRef.current;
      const minX = -(tabs.length - 1) * w;
      stripX.set(Math.max(minX, Math.min(0, ref.baseStripX + deltaX)));
    }
  }, [tabs.length, stripX]);

  const onTouchEnd = useCallback((e: React.TouchEvent) => {
    const ref = touchRef.current;
    ref.pending = false;
    if (!ref.active) return;
    ref.active = false;
    e.stopPropagation();

    const w = widthRef.current;
    if (!w) return;

    const current = stripX.get();
    const delta = current - ref.baseStripX;
    const baseIdx = Math.round(-ref.baseStripX / w);

    const elapsed = Math.max(1, Date.now() - ref.startTime);
    const velocity = Math.abs(delta) / (elapsed / 1000);
    const ratio = Math.abs(delta) / w;

    if ((ratio > 0.3 || velocity > 600) && Math.abs(delta) > 5) {
      const newIndex = Math.max(0, Math.min(tabs.length - 1, delta < 0 ? baseIdx + 1 : baseIdx - 1));
      if (newIndex !== activeIndexRef.current) {
        commitTab(tabs[newIndex]);
        return;
      }
    }

    // Snap back to current active tab
    const snapTarget = -activeIndexRef.current * w;
    animate(stripX, snapTarget, { type: "tween", duration: 0.15, ease: EASE });
  }, [tabs, stripX, commitTab]);

  return {
    handlers: { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: onTouchEnd },
    stripX,
    viewportRef,
    commitTab,
  };
}
