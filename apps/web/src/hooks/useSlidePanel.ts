import { useCallback, useState } from "react";
import { useDragControls, useMotionValue, animate } from "motion/react";
import { useSwipeDismiss, type SwipeDirection } from "./useSwipeDismiss";

export type SlideDirection = "left" | "right";

interface UseSlidePanelOptions {
  direction: SlideDirection;
  onDismiss: () => void;
  skipEntry?: boolean;
  fullDrag?: boolean;
  swipeDisabled?: boolean;
}

const EASE: [number, number, number, number] = [0.32, 0.72, 0, 1];

export function useSlidePanel({ direction, onDismiss, skipEntry, fullDrag, swipeDisabled }: UseSlidePanelOptions) {
  const dragControls = useDragControls();
  const panelX = useMotionValue(0);
  const [closing, setClosing] = useState(false);

  const dismiss = useCallback(() => {
    setClosing(true);
  }, []);

  const exitX = direction === "left" ? "-100%" : "100%";

  // fullDrag: reuse useSwipeDismiss for 1:1 finger tracking
  const swipeDismissDir: SwipeDirection = direction === "left" ? "left" : "right";
  const { handlers: swipeHandlers } = useSwipeDismiss({
    direction: swipeDismissDir,
    onDismiss,
    disabled: closing || !fullDrag || !!swipeDisabled,
    motionValue: panelX,
  });

  // ── Panel props ──

  const panelProps = fullDrag
    ? {
        style: { x: panelX },
        initial: skipEntry ? { x: 0 } : { x: exitX } as const,
        animate: closing ? { x: exitX } : { x: 0 },
        transition: { type: "tween" as const, duration: 0.25, ease: EASE },
        onAnimationComplete: () => { if (closing) onDismiss(); },
        ...swipeHandlers,
      }
    : {
        style: { x: panelX },
        initial: skipEntry ? { x: 0 } : { x: exitX } as const,
        animate: { x: closing ? exitX : 0 },
        transition: { type: "tween" as const, duration: 0.25, ease: EASE },
        onAnimationComplete: () => { if (closing) onDismiss(); },
        drag: (closing || swipeDisabled ? false : "x") as false | "x",
        dragControls,
        dragListener: false,
        dragConstraints:
          direction === "left" ? { right: 0 } : { left: 0 },
        dragElastic:
          direction === "left" ? { right: 0 } : { left: 0 },
        onDragEnd: (_: unknown, info: { offset: { x: number }; velocity: { x: number } }) => {
          if (direction === "right") {
            if (info.offset.x > 100 || info.velocity.x > 400) {
              setClosing(true);
            } else {
              animate(panelX, 0, { type: "tween", duration: 0.15 });
            }
          } else {
            if (info.offset.x < -100 || info.velocity.x < -400) {
              setClosing(true);
            } else {
              animate(panelX, 0, { type: "tween", duration: 0.15 });
            }
          }
        },
      };

  const edgeDragProps = {
    onPointerDown: (e: React.PointerEvent) => {
      if (!closing) dragControls.start(e);
    },
  };

  return { panelProps, edgeDragProps, dismiss, closing };
}
