import { create } from "zustand";

/**
 * The engine behind the tab screens' pager (components/TabPager).
 *
 * All four tab screens are mounted side by side in one strip, and the home
 * screen holds a second, inner strip with its two tabs. Two numbers say what
 * is on display: `o`, which tab screen (0..3, fractions while moving), and
 * `h`, which home tab (0..1). The engine turns them into transforms on the
 * strips, the home tabs' underline and the tab bar's highlight, moves them
 * with a spring (so a release carries the finger's speed on and a new touch
 * can catch the strip mid-flight), and tells React only two things: which
 * screens are the nearest ones, and where a move has come to rest.
 *
 * Positions are written straight to the DOM, once per frame. Nothing here
 * re-renders a page while it moves.
 */

export type Axis = "o" | "h";
const MAX: Record<Axis, number> = { o: 3, h: 1 };

interface PagerState {
  /** A pager is on the screen (the route is one of the tab bar's) */
  mounted: boolean;
  /** The tab screen nearest to what is shown */
  pane: number;
  /** The home tab nearest to what is shown */
  home: number;
}
export const usePager = create<PagerState>(() => ({ mounted: false, pane: 0, home: 0 }));

type Part = "root" | "strip" | "home" | "line" | "pill";
const el: Partial<Record<Part, HTMLElement | null>> = {};
const pos: Record<Axis, number> = { o: 0, h: 0 };
const target: Record<Axis, number> = { o: 0, h: 0 };
const speed: Record<Axis, number> = { o: 0, h: 0 };
const active: Record<Axis, boolean> = { o: false, h: false };
let width = 1;
let frame = 0;
let last = 0;
let pillHeld = false;
let dragging = false;
let settled: ((axis: Axis, index: number) => void) | null = null;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function measure() {
  width = el.root?.clientWidth || window.innerWidth || 1;
}

function apply() {
  // In shares of the strip's own width (four screens, two home tabs), so nothing depends on a measured size
  if (el.strip) el.strip.style.transform = `translate3d(${-pos.o * 25}%, 0, 0)`;
  if (el.home) el.home.style.transform = `translate3d(${-pos.h * 50}%, 0, 0)`;
  if (el.line) el.line.style.transform = `translate3d(${clamp(pos.h, 0, 1) * 100}%, 0, 0)`;
  if (el.pill && !pillHeld) el.pill.style.transform = `translate3d(${clamp(pos.o, 0, MAX.o) * 100}%, 0, 0)`;
  const pane = clamp(Math.round(pos.o), 0, MAX.o);
  const home = clamp(Math.round(pos.h), 0, MAX.h);
  const now = usePager.getState();
  if (now.pane !== pane || now.home !== home) usePager.setState({ pane, home });
}

/** While anything moves every screen is drawn; at rest only the one on display is. */
function setMoving(moving: boolean) {
  el.root?.toggleAttribute("data-moving", moving);
}

// A critically damped spring: quick, no overshoot, and it takes over whatever speed the finger had
const STIFFNESS = 320;
const DAMPING = 2 * Math.sqrt(STIFFNESS);

function tick(now: number) {
  const dt = Math.min(0.034, (now - last) / 1000) || 0.016;
  last = now;
  const done: Axis[] = [];
  let busy = false;
  for (const axis of ["o", "h"] as const) {
    if (!active[axis]) continue;
    // Two half steps keep it steady when a frame is dropped
    for (let i = 0; i < 2; i++) {
      const a = -STIFFNESS * (pos[axis] - target[axis]) - DAMPING * speed[axis];
      speed[axis] += (a * dt) / 2;
      pos[axis] += (speed[axis] * dt) / 2;
    }
    if (Math.abs(pos[axis] - target[axis]) < 0.0012 && Math.abs(speed[axis]) < 0.03) {
      pos[axis] = target[axis];
      speed[axis] = 0;
      active[axis] = false;
      done.push(axis);
    } else {
      busy = true;
    }
  }
  apply();
  if (busy) {
    frame = requestAnimationFrame(tick);
  } else {
    frame = 0;
    if (!dragging) setMoving(false);
  }
  for (const axis of done) settled?.(axis, target[axis]);
}

function run() {
  setMoving(true);
  if (frame) return;
  last = performance.now();
  frame = requestAnimationFrame(tick);
}

export const pager = {
  /** TabPager, the home screen and the tab bar hand over the elements the engine moves. */
  register(part: Part, node: HTMLElement | null) {
    el[part] = node;
    if (part === "root") {
      usePager.setState({ mounted: !!node });
      if (!node) {
        cancelAnimationFrame(frame);
        frame = 0;
        active.o = active.h = dragging = false;
      }
    }
    if (node) {
      measure();
      apply();
    }
  },
  /** Called when a move comes to rest on a screen: the place to change the route or the home tab. */
  onSettle(fn: typeof settled) {
    settled = fn;
  },
  resize() {
    measure();
    apply();
  },
  position: () => ({ ...pos }),
  /** Where each axis is, or is heading */
  target: () => ({ ...target }),
  width: () => width,
  /** Show a screen at once, with no animation (the route changed by itself). */
  jump(to: Partial<Record<Axis, number>>) {
    for (const axis of ["o", "h"] as const) {
      const value = to[axis];
      if (value === undefined) continue;
      pos[axis] = target[axis] = clamp(value, 0, MAX[axis]);
      speed[axis] = 0;
      active[axis] = false;
    }
    apply();
  },
  /** Slide to a screen. `velocity` is in screens per second, the way the finger was going. */
  go(axis: Axis, to: number, velocity = 0) {
    target[axis] = clamp(Math.round(to), 0, MAX[axis]);
    speed[axis] = velocity;
    active[axis] = true;
    run();
  },
  /** A finger takes hold of an axis: whatever was moving it stops where it is. */
  grab(axis: Axis) {
    dragging = true;
    active[axis] = false;
    speed[axis] = 0;
    setMoving(true);
  },
  /** The finger moves the axis; past either end it gives less and less. */
  drag(axis: Axis, value: number) {
    const max = MAX[axis];
    const over = value < 0 ? value : value > max ? value - max : 0;
    pos[axis] = over ? (value < 0 ? 0 : max) + over * 0.22 : value;
    apply();
  },
  release(axis: Axis, to: number, velocity: number) {
    dragging = false;
    this.go(axis, to, velocity);
  },
  /** The tab bar moves its highlight itself while a finger drags it. */
  holdPill(held: boolean) {
    pillHeld = held;
    if (!held) apply();
  },
};
