import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAISearchStore } from "@/stores/aiSearchStore";

/** The screens in the order a sideways swipe walks them: the home screen's two tabs, then the tab bar */
const STOPS = ["home:ai", "home:people", "/jobs", "/shortlist", "/profile"] as const;

const MIN_DISTANCE = 64;
const MAX_DURATION = 700;

/** A sideways drag there means something else: scrolling a row of chips, rewinding a video note, moving a caret */
function ownsSwipe(target: EventTarget | null): boolean {
  for (let node = target as HTMLElement | null; node && node !== document.body; node = node.parentElement) {
    if (node.matches("input, textarea, select, [contenteditable], [role=dialog], [role=slider], [data-no-swipe]")) return true;
    if (node.scrollWidth > node.clientWidth + 1) {
      const overflow = getComputedStyle(node).overflowX;
      if (overflow === "auto" || overflow === "scroll") return true;
    }
  }
  return false;
}

/**
 * Moving around by swiping: on the tab bar's screens a swipe to the left opens
 * the next one and a swipe to the right the previous one, the home screen's
 * two tabs included (AI match → people → jobs → favourites → profile). Pages
 * inside (a vacancy, someone's profile, settings) are left alone: there the
 * swipe from the edge is the phone's own "back". `onMove` is told which way
 * the screen changed, so the shell can lead the new one in from that side.
 */
export function useSwipeNav(onMove: (direction: 1 | -1) => void) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const live = useRef({ pathname, navigate, onMove });
  live.current = { pathname, navigate, onMove };

  useEffect(() => {
    let start: { x: number; y: number; at: number } | null = null;

    const onStart = (e: TouchEvent) => {
      start = null;
      if (e.touches.length !== 1 || ownsSwipe(e.target) || document.querySelector("[role=dialog]")) return;
      const touch = e.touches[0];
      start = { x: touch.clientX, y: touch.clientY, at: Date.now() };
    };
    const onEnd = (e: TouchEvent) => {
      const from = start;
      start = null;
      if (!from || e.touches.length > 0) return;
      const touch = e.changedTouches[0];
      const dx = touch.clientX - from.x;
      const dy = touch.clientY - from.y;
      if (Math.abs(dx) < MIN_DISTANCE || Math.abs(dx) < Math.abs(dy) * 2 || Date.now() - from.at > MAX_DURATION) return;
      // Text being selected is not a swipe
      if (window.getSelection()?.toString()) return;

      const { pathname, navigate, onMove } = live.current;
      const search = useAISearchStore.getState();
      const here = pathname === "/" ? `home:${search.mode}` : pathname;
      const index = STOPS.indexOf(here as (typeof STOPS)[number]);
      if (index < 0) return;
      const direction = dx < 0 ? 1 : -1;
      const next = STOPS[index + direction];
      if (!next) return;

      onMove(direction);
      if (next.startsWith("home:")) {
        search.setMode(next === "home:ai" ? "ai" : "people");
        if (pathname !== "/") navigate("/");
      } else {
        navigate(next);
      }
    };
    const onCancel = () => {
      start = null;
    };

    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", onCancel, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onCancel);
    };
  }, []);
}
