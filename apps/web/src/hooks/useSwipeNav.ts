import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { STOPS, currentStop, openStop } from "@/lib/tabNav";
import { dragCancel, dragMove, dragStart, isSliding, slide } from "@/lib/screenSlide";

/** How far the finger goes before the drag is taken to be sideways */
const LOCK = 12;
/** At the first and last screen the page still gives a little, then springs back */
const RUBBER = 0.18;

/** A sideways drag there means something else: scrolling a row of chips, rewinding a video note, moving a caret */
function ownsSwipe(target: EventTarget | null): boolean {
  for (let node = target as HTMLElement | null; node && node !== document.body; node = node.parentElement) {
    if (node.matches("input, textarea, select, nav, [contenteditable], [role=dialog], [role=slider], [data-no-swipe]")) return true;
    if (node.scrollWidth > node.clientWidth + 1) {
      const overflow = getComputedStyle(node).overflowX;
      if (overflow === "auto" || overflow === "scroll") return true;
    }
  }
  return false;
}

/**
 * Moving around by swiping: on the tab bar's screens the page follows a finger
 * dragged sideways, and let go far or fast enough it gives way to the next one
 * (to the left) or the previous one (to the right), the home screen's two tabs
 * included: AI match → people → jobs → favourites → profile. Pages inside
 * (a vacancy, someone's profile, settings) are left alone.
 */
export function useSwipeNav() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const live = useRef({ pathname, navigate });
  live.current = { pathname, navigate };

  useEffect(() => {
    let touch: { x: number; y: number; at: number; index: number; locked: boolean; dx: number } | null = null;

    const shown = (dx: number, index: number) => (STOPS[index + (dx < 0 ? 1 : -1)] ? dx : dx * RUBBER);

    const onStart = (e: TouchEvent) => {
      touch = null;
      if (e.touches.length !== 1 || isSliding() || ownsSwipe(e.target) || document.querySelector("[role=dialog]")) return;
      const index = currentStop(live.current.pathname);
      if (index < 0) return;
      const t = e.touches[0];
      touch = { x: t.clientX, y: t.clientY, at: Date.now(), index, locked: false, dx: 0 };
    };

    const onMove = (e: TouchEvent) => {
      if (!touch) return;
      if (e.touches.length !== 1) return onCancel();
      const t = e.touches[0];
      const dx = t.clientX - touch.x;
      const dy = t.clientY - touch.y;
      if (!touch.locked) {
        // Up or down first: it is a scroll. Text being selected is not a swipe either
        if (Math.abs(dy) > LOCK && Math.abs(dy) >= Math.abs(dx)) return void (touch = null);
        if (Math.abs(dx) < LOCK || Math.abs(dx) < Math.abs(dy) * 1.3) return;
        if (window.getSelection()?.toString()) return void (touch = null);
        touch.locked = true;
        dragStart();
      }
      if (e.cancelable) e.preventDefault();
      touch.dx = dx;
      dragMove(shown(dx, touch.index));
    };

    const onEnd = () => {
      const t = touch;
      touch = null;
      if (!t?.locked) return;
      const direction = t.dx < 0 ? 1 : -1;
      const next = STOPS[t.index + direction];
      const speed = Math.abs(t.dx) / Math.max(1, Date.now() - t.at);
      const far = Math.abs(t.dx) > window.innerWidth * 0.3 || (speed > 0.45 && Math.abs(t.dx) > 36);
      if (!next || !far) return dragCancel(shown(t.dx, t.index));
      const { pathname, navigate } = live.current;
      slide(direction, () => openStop(next, pathname, navigate), t.dx);
    };

    const onCancel = () => {
      const t = touch;
      touch = null;
      if (t?.locked) dragCancel(shown(t.dx, t.index));
    };

    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", onCancel, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onCancel);
    };
  }, []);
}
