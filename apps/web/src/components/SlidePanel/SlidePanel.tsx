import { type ReactNode, forwardRef, useImperativeHandle, useEffect } from "react";
import { motion } from "motion/react";
import { useSlidePanel, type SlideDirection } from "@/hooks/useSlidePanel";
import styles from "./SlidePanel.module.scss";

interface SlidePanelProps {
  direction: SlideDirection;
  onDismiss: () => void;
  children: ReactNode;
  skipEntry?: boolean;
  fullDrag?: boolean;
  swipeDisabled?: boolean;
}

export interface SlidePanelHandle {
  dismiss: () => void;
}

export const SlidePanel = forwardRef<SlidePanelHandle, SlidePanelProps>(
  function SlidePanel({ direction, onDismiss, children, skipEntry, fullDrag, swipeDisabled }, ref) {
    const { panelProps, edgeDragProps, dismiss } = useSlidePanel({ direction, onDismiss, skipEntry, fullDrag, swipeDisabled });

    useImperativeHandle(ref, () => ({ dismiss }), [dismiss]);

    useEffect(() => {
      const prevBody = document.body.style.overflow;
      const prevHtml = document.documentElement.style.overflow;
      document.body.style.overflow = "hidden";
      document.documentElement.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = prevBody;
        document.documentElement.style.overflow = prevHtml;
      };
    }, []);

    return (
      <motion.div
        className={styles.panel}
        {...panelProps}
      >
        {!fullDrag && (
          <div
            className={`${styles.edgeDrag} ${direction === "left" ? styles.edgeDragRight : styles.edgeDragLeft}`}
            {...edgeDragProps}
          />
        )}
        {children}
      </motion.div>
    );
  },
);
