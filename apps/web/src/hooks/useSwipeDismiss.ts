import { useCallback, useRef } from "react";
import { useMotionValue, animate, type MotionValue } from "motion/react";

export type SwipeAxis = "x" | "y";
export type SwipeDirection = "left" | "right" | "up" | "down";

interface UseSwipeDismissOptions {
  /** Which direction the user swipes to dismiss */
  direction: SwipeDirection;
  /** Called when the swipe completes dismissal */
  onDismiss: () => void;
  /** Fraction of screen to trigger dismiss (0-1, default 0.4) */
  threshold?: number;
  /** Velocity to trigger dismiss in px/s (default 500) */
  velocityThreshold?: number;
  /** Disabled state — ignores all touch events */
  disabled?: boolean;
  /** Optional existing motion value to drive (creates one internally if omitted) */
  motionValue?: MotionValue<number>;
}

const DIR_LOCK = 10; // px to decide swipe vs scroll
const EASE: [number, number, number, number] = [0.32, 0.72, 0, 1];

function getAxis(dir: SwipeDirection): SwipeAxis {
  return dir === "left" || dir === "right" ? "x" : "y";
}

function getExitPx(dir: SwipeDirection): number {
  switch (dir) {
    case "left": return -window.innerWidth;
    case "right": return window.innerWidth;
    case "up": return -window.innerHeight;
    case "down": return window.innerHeight;
  }
}

function getScreenSize(dir: SwipeDirection): number {
  return dir === "left" || dir === "right" ? window.innerWidth : window.innerHeight;
}

export function useSwipeDismiss({
  direction,
  onDismiss,
  threshold = 0.4,
  velocityThreshold = 500,
  disabled = false,
  motionValue: externalMv,
}: UseSwipeDismissOptions) {
  const internalMv = useMotionValue(0);
  const mv = externalMv ?? internalMv;

  const axis = getAxis(direction);
  const touchRef = useRef({ startX: 0, startY: 0, startTime: 0, pending: false, active: false });

  const onTouchStart = useCallback((e: React.TouchEvent) => {
    if (disabled) return;
    const t = e.touches[0];
    touchRef.current = {
      startX: t.clientX,
      startY: t.clientY,
      startTime: Date.now(),
      pending: true,
      active: false,
    };
  }, [disabled]);

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    const ref = touchRef.current;
    if (!ref.pending && !ref.active) return;

    const t = e.touches[0];
    const deltaX = t.clientX - ref.startX;
    const deltaY = t.clientY - ref.startY;

    // Primary and cross-axis deltas based on swipe axis
    const primary = axis === "x" ? deltaX : deltaY;
    const cross = axis === "x" ? Math.abs(deltaY) : Math.abs(deltaX);

    // Still deciding direction
    if (ref.pending) {
      if (cross > DIR_LOCK) {
        // Cross-axis scroll — cancel
        ref.pending = false;
        return;
      }
      if (Math.abs(primary) > DIR_LOCK) {
        // Check swipe matches dismiss direction
        const isCorrect =
          direction === "left" ? primary < 0 :
          direction === "right" ? primary > 0 :
          direction === "up" ? primary < 0 :
          primary > 0;

        if (isCorrect) {
          ref.pending = false;
          ref.active = true;
        } else {
          ref.pending = false;
          return;
        }
      }
      return;
    }

    // Active — follow finger 1:1
    if (ref.active) {
      const clamped =
        direction === "left" || direction === "up"
          ? Math.min(0, primary)
          : Math.max(0, primary);
      mv.set(clamped);
    }
  }, [axis, direction, mv, disabled]);

  const onTouchEnd = useCallback(() => {
    const ref = touchRef.current;
    ref.pending = false;
    if (!ref.active) return;
    ref.active = false;

    const current = mv.get();
    const elapsed = Date.now() - ref.startTime;
    const velocity = Math.abs(current) / (elapsed / 1000);
    const ratio = Math.abs(current) / getScreenSize(direction);
    const exitPx = getExitPx(direction);

    if (ratio > threshold || velocity > velocityThreshold) {
      // Dismiss — animate the remaining distance
      const remaining = Math.abs(exitPx) - Math.abs(current);
      const duration = Math.max(0.1, Math.min(0.25, remaining / getScreenSize(direction) * 0.3));
      animate(mv, exitPx, {
        type: "tween", duration, ease: EASE,
        onComplete: onDismiss,
      });
    } else {
      // Snap back
      animate(mv, 0, { type: "tween", duration: 0.15, ease: EASE });
    }
  }, [mv, direction, threshold, velocityThreshold, onDismiss]);

  return {
    /** Bind these to the swipeable element */
    handlers: { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel: onTouchEnd },
    /** Motion value tracking the swipe offset (bind to style.x or style.y) */
    motionValue: mv,
    /** Swipe axis ("x" or "y") */
    axis,
  };
}
