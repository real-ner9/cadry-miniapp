import { create } from "zustand";

/**
 * The engine behind the tab screens' pager (components/TabPager).
 *
 * All four tab screens are mounted side by side in one strip, and the home
 * screen holds a second, inner strip with its two tabs. Two numbers say what
 * is on display: `o`, which tab screen (0..3, fractions while moving), and
 * `h`, which home tab (0..1). The engine turns them into transforms on the
 * strips, the home tabs' underline and the tab bar's lens.
 *
 * Everything that moves is written straight to the DOM from one
 * requestAnimationFrame loop: a finger is followed through a short smoothing
 * (touch events come at 60 a second, screens draw at up to 120), and a release
 * is carried on by a critically damped spring that starts at the finger's
 * speed and can be caught again mid-flight. React hears nothing while things
 * move. Only at rest does the engine say which screen is shown (`usePager`)
 * and call `onRest`, which is where the address and the home tab change.
 * A re-render in the middle of a move is what makes a pager stutter.
 */

export type Axis = "o" | "h";
const AXES = ["o", "h"] as const;
const MAX: Record<Axis, number> = { o: 3, h: 1 };

interface PagerState {
  /** A pager is on the screen (the route is one of the tab bar's) */
  mounted: boolean;
  /** The tab screen shown, as of the last rest */
  pane: number;
  /** The home tab shown, as of the last rest */
  home: number;
}
export const usePager = create<PagerState>(() => ({ mounted: false, pane: 0, home: 0 }));

type Part = "root" | "strip" | "home" | "line" | "lens" | "bar";
const el: Partial<Record<Part, HTMLElement | null>> = {};
const pos: Record<Axis, number> = { o: 0, h: 0 };
const target: Record<Axis, number> = { o: 0, h: 0 };
const speed: Record<Axis, number> = { o: 0, h: 0 };
const springing: Record<Axis, boolean> = { o: false, h: false };
/** The axis a finger holds, and where the finger wants it */
let held: Axis | null = null;
let heldAt = 0;
let width = 1;
let frame = 0;
let last = 0;
let lensHeld = false;
let lit = -1;
let rested: ((at: Record<Axis, number>) => void) | null = null;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

function apply() {
  // In shares of the strip's own width (four screens, two home tabs), so nothing depends on a measured size
  if (el.strip) el.strip.style.transform = `translate3d(${-pos.o * 25}%, 0, 0)`;
  if (el.home) el.home.style.transform = `translate3d(${-pos.h * 50}%, 0, 0)`;
  if (el.line) el.line.style.transform = `translate3d(${clamp(pos.h, 0, 1) * 100}%, 0, 0)`;
  if (!lensHeld) {
    if (el.lens) el.lens.style.transform = `translate3d(${clamp(pos.o, 0, MAX.o) * 100}%, 0, 0)`;
    light(clamp(Math.round(pos.o), 0, MAX.o));
  }
}

/** Which item of the tab bar is lit: an attribute the bar's CSS reads, not React state. */
function light(index: number) {
  if (index === lit && el.bar?.dataset.lit === String(index)) return;
  lit = index;
  if (el.bar) el.bar.dataset.lit = String(index);
}

// A critically damped spring: quick, no overshoot, and it takes over whatever speed the finger had
const STIFFNESS = 300;
const DAMPING = 2 * Math.sqrt(STIFFNESS);
/** Seconds for the strip to cover most of the way to the finger: short enough to feel attached */
const FOLLOW = 0.022;

function tick(now: number) {
  const dt = clamp((now - last) / 1000, 0.001, 0.034);
  last = now;
  let busy = false;
  for (const axis of AXES) {
    if (held === axis) {
      pos[axis] += (heldAt - pos[axis]) * (1 - Math.exp(-dt / FOLLOW));
      busy = true;
    } else if (springing[axis]) {
      // Two half steps keep it steady when a frame is dropped
      for (let i = 0; i < 2; i++) {
        const a = -STIFFNESS * (pos[axis] - target[axis]) - DAMPING * speed[axis];
        speed[axis] += (a * dt) / 2;
        pos[axis] += (speed[axis] * dt) / 2;
      }
      if (Math.abs(pos[axis] - target[axis]) < 0.0008 && Math.abs(speed[axis]) < 0.02) {
        pos[axis] = target[axis];
        speed[axis] = 0;
        springing[axis] = false;
      } else {
        busy = true;
      }
    }
  }
  apply();
  if (busy) {
    frame = requestAnimationFrame(tick);
  } else {
    frame = 0;
    rest();
  }
}

function run() {
  // For tests and styles that need to know; nothing is drawn differently because of it
  el.root?.setAttribute("data-moving", "");
  if (frame) return;
  last = performance.now();
  frame = requestAnimationFrame(tick);
}

/** Nothing moves any more: now React and the address may catch up. */
function rest() {
  el.root?.removeAttribute("data-moving");
  const pane = clamp(Math.round(pos.o), 0, MAX.o);
  const home = clamp(Math.round(pos.h), 0, MAX.h);
  const now = usePager.getState();
  if (now.pane !== pane || now.home !== home) usePager.setState({ pane, home });
  rested?.({ o: pane, h: home });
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
        springing.o = springing.h = false;
        held = null;
      }
    }
    if (node) {
      width = el.root?.clientWidth || window.innerWidth || 1;
      apply();
    }
  },
  /** Called every time movement comes to rest: the place to change the address or the home tab. */
  onRest(fn: typeof rested) {
    rested = fn;
  },
  resize() {
    width = el.root?.clientWidth || window.innerWidth || 1;
    apply();
  },
  position: () => ({ ...pos }),
  /** Where each axis is, or is heading */
  target: () => ({ ...target }),
  /** A finger holds the pager or a spring is still carrying it */
  busy: () => held !== null || springing.o || springing.h,
  width: () => width,
  /** Show a screen at once, with no animation (the route changed by itself). */
  jump(to: Partial<Record<Axis, number>>) {
    for (const axis of AXES) {
      const value = to[axis];
      if (value === undefined) continue;
      pos[axis] = target[axis] = clamp(value, 0, MAX[axis]);
      speed[axis] = 0;
      springing[axis] = false;
    }
    apply();
    usePager.setState({ pane: Math.round(pos.o), home: Math.round(pos.h) });
  },
  /** Slide to a screen. `velocity` is in screens per second, the way the finger was going. */
  go(axis: Axis, to: number, velocity = 0) {
    target[axis] = clamp(Math.round(to), 0, MAX[axis]);
    speed[axis] = velocity;
    springing[axis] = true;
    run();
  },
  /** A finger takes hold of an axis: whatever was moving it stops where it is. */
  grab(axis: Axis) {
    held = axis;
    heldAt = pos[axis];
    springing[axis] = false;
    speed[axis] = 0;
    run();
  },
  /** The finger moves the axis; past either end it gives less and less. */
  drag(axis: Axis, value: number) {
    if (held !== axis) return;
    const max = MAX[axis];
    const over = value < 0 ? value : value > max ? value - max : 0;
    heldAt = over ? (value < 0 ? 0 : max) + over * 0.22 : value;
  },
  /** Where the finger has the axis right now (the strip itself is a frame behind) */
  heldAt: () => heldAt,
  release(axis: Axis, to: number, velocity: number) {
    if (held === axis) held = null;
    this.go(axis, to, velocity);
  },
  /** The tab bar moves its lens and lights its items itself while a finger drags along it. */
  holdLens(isHeld: boolean) {
    lensHeld = isHeld;
    if (!isHeld) apply();
  },
  light,
};
