import type { Slider } from "./slider";

/** How far the finger goes before the drag is taken to be sideways */
const LOCK = 10;
/** Pages per millisecond: a flick this fast turns the page however short it was */
const FLICK = 0.00045;

/** The pager that has the finger. One touch moves one pager, and the innermost gets the first say */
let owner: object | null = null;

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

/**
 * Lets a finger dragged sideways over `root` move a slider: it follows the
 * finger, and let go far or fast enough it goes on to the next page, one page
 * per swipe. Returns the function that takes the listeners off.
 *
 * Pagers nest (the home screen's tabs sit inside the tab screens' pager). Both
 * hear the same touch; the inner one is asked first, through `canTake`, and
 * when it has nowhere to go in that direction (it is on its last tab) it
 * leaves the touch to the outer one.
 */
export function attachSwipe(root: HTMLElement, slider: Slider, max: number, canTake: (direction: 1 | -1) => boolean = () => true): () => void {
  const me = {};
  let touch: { x: number; y: number; taken: boolean; base: number; from: number; lastX: number; lastAt: number; speed: number } | null = null;
  const width = () => root.clientWidth || window.innerWidth || 1;

  const onStart = (e: TouchEvent) => {
    touch = null;
    if (e.touches.length !== 1 || ownsSwipe(e.target, root)) return;
    const t = e.touches[0];
    touch = { x: t.clientX, y: t.clientY, taken: false, base: 0, from: 0, lastX: t.clientX, lastAt: e.timeStamp, speed: 0 };
  };

  const onMove = (e: TouchEvent) => {
    if (!touch) return;
    if (e.touches.length !== 1) return onEnd();
    const t = e.touches[0];
    const dx = t.clientX - touch.x;
    const dy = t.clientY - touch.y;
    if (!touch.taken) {
      // Up or down first: it is a scroll. Text being selected is not a swipe either
      if (Math.abs(dy) > LOCK && Math.abs(dy) >= Math.abs(dx)) return void (touch = null);
      if (Math.abs(dx) < LOCK || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      if (window.getSelection()?.toString()) return void (touch = null);
      if ((owner && owner !== me) || !canTake(dx < 0 ? 1 : -1)) return void (touch = null);
      owner = me;
      touch.taken = true;
      touch.base = slider.pos();
      // Caught mid-flight, the page it was flying to is the one this drag starts from
      touch.from = slider.target();
      // The drag counts from where it was recognised, so the page does not jump by the first few pixels
      touch.x = t.clientX;
      slider.grab();
    }
    if (e.cancelable) e.preventDefault();
    const dt = e.timeStamp - touch.lastAt;
    if (dt > 0) {
      // Smoothed, so one odd sample at the lift does not decide the flick
      touch.speed = touch.speed * 0.4 + ((t.clientX - touch.lastX) / dt) * 0.6;
      touch.lastX = t.clientX;
      touch.lastAt = e.timeStamp;
    }
    slider.drag(touch.base - (t.clientX - touch.x) / width());
  };

  const onEnd = (e?: TouchEvent) => {
    const t = touch;
    touch = null;
    if (!t?.taken) return;
    if (owner === me) owner = null;
    const at = slider.heldAt();
    // A finger that stopped before lifting is not flicking
    const stale = e ? e.timeStamp - t.lastAt > 90 : true;
    const speed = stale ? 0 : -t.speed / width();
    // A flick turns the page however short, but not a twitch of a few pixels
    const flick = Math.abs(at - t.base) > 0.06 ? speed : 0;
    const to = flick > FLICK ? Math.floor(at + 0.5) + 1 : flick < -FLICK ? Math.ceil(at - 0.5) - 1 : Math.round(at);
    // One page per swipe: no further than the neighbour of the one the drag began from
    const next = Math.min(max, Math.max(0, Math.min(t.from + 1, Math.max(t.from - 1, to))));
    slider.release(next, speed * 1000);
  };
  const onCancel = () => onEnd();

  root.addEventListener("touchstart", onStart, { passive: true });
  root.addEventListener("touchmove", onMove, { passive: false });
  root.addEventListener("touchend", onEnd, { passive: true });
  root.addEventListener("touchcancel", onCancel, { passive: true });
  return () => {
    if (owner === me) owner = null;
    root.removeEventListener("touchstart", onStart);
    root.removeEventListener("touchmove", onMove);
    root.removeEventListener("touchend", onEnd);
    root.removeEventListener("touchcancel", onCancel);
  };
}
