import { create } from "zustand";
import { createSlider } from "./slider";

/**
 * The tab screens' pager (components/TabPager): which of the four screens is
 * on display. The movement itself is a Slider (lib/slider); this module is
 * what it moves (the strip of screens, the tab bar's lens and which of the
 * bar's items is lit) and what React gets to know: only the screen it came to
 * rest on (`usePager`), and `onRest`, where the address changes.
 */

const MAX = 3;

interface PagerState {
  /** A pager is on the screen (the route is one of the tab bar's) */
  mounted: boolean;
  /** The tab screen shown, as of the last rest */
  pane: number;
}
export const usePager = create<PagerState>(() => ({ mounted: false, pane: 0 }));

type Part = "root" | "strip" | "lens" | "bar";
const el: Partial<Record<Part, HTMLElement | null>> = {};
let lensHeld = false;
let lit = -1;
let rested: ((pane: number) => void) | null = null;

/** Which item of the tab bar is lit: an attribute the bar's CSS reads, not React state. */
function light(index: number) {
  if (index === lit && el.bar?.dataset.lit === String(index)) return;
  lit = index;
  if (el.bar) el.bar.dataset.lit = String(index);
}

const slider = createSlider(
  MAX,
  (pos) => {
    // In shares of the strip's own width (four screens), so nothing depends on a measured size
    if (el.strip) el.strip.style.transform = `translate3d(${-pos * 25}%, 0, 0)`;
    if (lensHeld) return;
    const within = Math.min(MAX, Math.max(0, pos));
    if (el.lens) el.lens.style.transform = `translate3d(${within * 100}%, 0, 0)`;
    light(Math.round(within));
  },
  (pane) => {
    if (usePager.getState().pane !== pane) usePager.setState({ pane });
    rested?.(pane);
  },
  // For tests and styles that need to know; nothing is drawn differently because of it
  (moving) => el.root?.toggleAttribute("data-moving", moving),
);

export const pager = {
  slider,
  max: MAX,
  /** TabPager and the tab bar hand over the elements the pager moves. */
  register(part: Part, node: HTMLElement | null) {
    el[part] = node;
    if (part === "root") {
      usePager.setState({ mounted: !!node });
      if (!node) slider.destroy();
    }
    if (node) slider.refresh();
  },
  /** Called every time movement comes to rest: the place to change the address. */
  onRest(fn: typeof rested) {
    rested = fn;
  },
  /** Show a screen at once, with no animation (the route changed by itself). */
  jump(pane: number) {
    slider.jump(pane);
    usePager.setState({ pane: slider.target() });
  },
  go: (pane: number) => slider.go(pane),
  target: () => slider.target(),
  busy: () => slider.busy(),
  /** The tab bar moves its lens and lights its items itself while a finger drags along it. */
  holdLens(isHeld: boolean) {
    lensHeld = isHeld;
    if (!isHeld) slider.refresh();
  },
  light,
};
