/**
 * Sliding between the tab bar's screens, the way a native pager does it: the
 * screen follows the finger, and on a change the old one leaves to one side
 * while the new one comes in from the other.
 *
 * Pages scroll the window and pin their header and search field with
 * `position: fixed`, and a transform on an ancestor would unpin those. So for
 * the length of a slide the screen is "frozen": the outer wrapper becomes a
 * fixed box the size of the viewport (the transform goes on it, and the pinned
 * parts hold on to it), and the inner one shows the page at the scroll offset
 * the window had. Afterwards both go back to plain blocks and the window
 * scrolls again. The screen that leaves is a lifeless copy of its DOM, since
 * React has already replaced the real one.
 */

const EASE = "cubic-bezier(0.32, 0.72, 0, 1)";

let outer: HTMLElement | null = null;
let inner: HTMLElement | null = null;
/** The window's scroll offset while the screen is frozen; null when it is not */
let frozenAt: number | null = null;
let sliding = false;
let onCommitted: (() => void) | null = null;

/** Layout hands over its two wrappers (outer around the header and the page, inner around the page). */
export function mountSlide(outerEl: HTMLElement | null, innerEl: HTMLElement | null) {
  outer = outerEl;
  inner = innerEl;
}

/** Layout calls this when the screen on display has changed (route or home tab). */
export function screenCommitted() {
  onCommitted?.();
  onCommitted = null;
}

export const isSliding = () => sliding;

const shift = (x: number) => `translate3d(${x}px, 0, 0)`;

function freeze() {
  if (!outer || !inner || frozenAt !== null) return;
  frozenAt = window.scrollY;
  outer.style.cssText = `position: fixed; top: 0; left: 0; right: 0; height: ${window.innerHeight}px; will-change: transform;`;
  inner.style.cssText = "height: 100%; overflow: hidden;";
  inner.scrollTop = frozenAt;
}

function unfreeze(scrollTo: number) {
  if (!outer || !inner || frozenAt === null) return;
  outer.style.cssText = "";
  inner.style.cssText = "";
  frozenAt = null;
  window.scrollTo(0, scrollTo);
}

/** The finger has started dragging the screen sideways. */
export function dragStart() {
  if (!sliding) freeze();
}

export function dragMove(dx: number) {
  if (outer && frozenAt !== null && !sliding) outer.style.transform = shift(dx);
}

/** The finger let go without changing the screen: it settles back where it was. */
export function dragCancel(dx: number) {
  if (!outer || frozenAt === null || sliding) return;
  const back = frozenAt;
  if (Math.abs(dx) < 1) return unfreeze(back);
  sliding = true;
  const el = outer;
  el.style.transform = "";
  el.animate([{ transform: shift(dx) }, { transform: shift(0) }], { duration: 220, easing: EASE }).finished.finally(() => {
    sliding = false;
    unfreeze(back);
  });
}

/**
 * Change the screen with a slide. `direction` 1 brings the new one in from the
 * right, -1 from the left; `apply` does the actual change (navigate, switch the
 * tab); `fromDx` is where the finger left the screen, 0 for a tap.
 */
export function slide(direction: 1 | -1, apply: () => void, fromDx = 0) {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!outer || !inner || sliding || still) {
    if (frozenAt !== null && !sliding) unfreeze(0);
    apply();
    return;
  }
  sliding = true;
  freeze();
  const el = outer;
  const page = inner;
  const width = window.innerWidth;

  // What leaves: a copy of the screen as it stands, in the same place
  const ghost = el.cloneNode(true) as HTMLElement;
  ghost.setAttribute("aria-hidden", "true");
  ghost.style.pointerEvents = "none";
  ghost.style.transform = shift(fromDx);
  ghost.querySelectorAll("video").forEach((v) => v.removeAttribute("autoplay"));
  ghost.querySelectorAll("[id]").forEach((n) => n.removeAttribute("id"));
  el.parentNode?.insertBefore(ghost, el);
  const ghostPage = ghost.querySelector<HTMLElement>("[data-slide-inner]");
  if (ghostPage) ghostPage.scrollTop = page.scrollTop;

  // What comes: the real screen, parked off the edge until React has drawn the new one
  const start = fromDx + direction * width;
  el.style.transform = shift(start);
  const committed = new Promise<void>((resolve) => {
    onCommitted = resolve;
    setTimeout(resolve, 300);
  });
  apply();

  committed.then(() => {
    page.scrollTop = 0;
    const duration = Math.max(180, Math.round(320 * (Math.abs(start) / width)));
    const options = { duration, easing: EASE, fill: "forwards" as const };
    ghost.animate([{ transform: shift(fromDx) }, { transform: shift(-direction * width) }], options);
    el.animate([{ transform: shift(start) }, { transform: shift(0) }], options).finished.finally(() => {
      ghost.remove();
      el.getAnimations().forEach((a) => a.cancel());
      sliding = false;
      unfreeze(0);
    });
  });
}
