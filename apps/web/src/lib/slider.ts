/**
 * One axis of a pager: a position between 0 and `max` (whole numbers are
 * pages, fractions are in between) that a finger drags and a spring carries
 * on. The tab screens' pager and SwipeTabs are each one of these.
 *
 * It owns no elements. Every frame it hands the position to `apply`, which
 * writes transforms straight to the DOM; React is told nothing until movement
 * stops and `onRest` is called with the page it stopped on. A re-render in the
 * middle of a move is what makes a pager stutter.
 *
 * A finger is followed through a short smoothing (touch events come at 60 a
 * second, screens draw at up to 120). A release is a critically damped spring
 * that starts at the finger's speed: quick, no overshoot, and it can be caught
 * again mid-flight.
 */
export interface Slider {
  pos(): number;
  /** The page it is on, or heading to */
  target(): number;
  /** A finger holds it or the spring is still carrying it */
  busy(): boolean;
  /** Show a page at once, with no animation */
  jump(page: number): void;
  /** Slide to a page. `velocity` is in pages per second, the way the finger was going */
  go(page: number, velocity?: number): void;
  /** A finger takes hold: whatever was moving it stops where it is */
  grab(): void;
  /** The finger moves it; past either end it gives less and less */
  drag(value: number): void;
  /** Where the finger has it right now (what is drawn is a frame behind) */
  heldAt(): number;
  release(page: number, velocity: number): void;
  /** Draw the current position again (an element it moves was just mounted) */
  refresh(): void;
  destroy(): void;
}

const STIFFNESS = 300;
const DAMPING = 2 * Math.sqrt(STIFFNESS);
/** Seconds for the page to cover most of the way to the finger: short enough to feel attached */
const FOLLOW = 0.022;

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

export function createSlider(
  max: number,
  apply: (pos: number) => void,
  onRest: (page: number) => void,
  /** Told when movement starts and stops (for an attribute tests and styles can read) */
  onMoving?: (moving: boolean) => void,
): Slider {
  let pos = 0;
  let target = 0;
  let speed = 0;
  let springing = false;
  let held = false;
  let heldAt = 0;
  let frame = 0;
  let last = 0;

  const tick = (now: number) => {
    const dt = clamp((now - last) / 1000, 0.001, 0.034);
    last = now;
    if (held) {
      pos += (heldAt - pos) * (1 - Math.exp(-dt / FOLLOW));
    } else if (springing) {
      // Two half steps keep it steady when a frame is dropped
      for (let i = 0; i < 2; i++) {
        const a = -STIFFNESS * (pos - target) - DAMPING * speed;
        speed += (a * dt) / 2;
        pos += (speed * dt) / 2;
      }
      if (Math.abs(pos - target) < 0.0008 && Math.abs(speed) < 0.02) {
        pos = target;
        speed = 0;
        springing = false;
      }
    }
    apply(pos);
    if (held || springing) {
      frame = requestAnimationFrame(tick);
    } else {
      frame = 0;
      onMoving?.(false);
      onRest(clamp(Math.round(pos), 0, max));
    }
  };

  const run = () => {
    if (frame) return;
    onMoving?.(true);
    last = performance.now();
    frame = requestAnimationFrame(tick);
  };

  return {
    pos: () => pos,
    target: () => target,
    busy: () => held || springing,
    jump(page) {
      pos = target = clamp(page, 0, max);
      speed = 0;
      springing = false;
      apply(pos);
    },
    go(page, velocity = 0) {
      target = clamp(Math.round(page), 0, max);
      speed = velocity;
      springing = true;
      run();
    },
    grab() {
      held = true;
      heldAt = pos;
      springing = false;
      speed = 0;
      run();
    },
    drag(value) {
      if (!held) return;
      const over = value < 0 ? value : value > max ? value - max : 0;
      heldAt = over ? (value < 0 ? 0 : max) + over * 0.22 : value;
    },
    heldAt: () => heldAt,
    release(page, velocity) {
      held = false;
      this.go(page, velocity);
    },
    refresh: () => apply(pos),
    destroy() {
      cancelAnimationFrame(frame);
      frame = 0;
      held = springing = false;
    },
  };
}
