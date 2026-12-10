import { useEffect, useRef, useState, useCallback, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "@phosphor-icons/react";
import styles from "./BottomSheet.module.scss";

// How it moves (the same feel as an iOS sheet):
//   - the handle at the top always drags the sheet;
//   - the body drags it only when scrolled to the top and the finger goes down, otherwise the body scrolls;
//   - the sheet follows the finger 1:1 downwards and gives a little upwards;
//   - let go past a third of its height, or with a flick, and it closes; otherwise it springs back.
// The drag writes the transform straight to the element (no state per move, so no re-renders), and a
// non-passive touchmove listener holds off native scrolling only while the sheet is being dragged.

const CLOSE_RATIO = 0.32; // let go below this share of the height: close
const FLICK_VELOCITY = 0.55; // px/ms downwards at release: close whatever the distance
const COMMIT_SLOP = 8; // px of downward travel before the gesture is the sheet's
const EXIT_MS = 300;

const SPRING = "transform 0.42s cubic-bezier(0.22, 1.2, 0.36, 1)";
const SLIDE = "transform 0.30s cubic-bezier(0.32, 0.72, 0, 1)";
const FADE = "opacity 0.28s ease";

interface DragState {
  mode: "idle" | "maybe" | "drag";
  fromGrabber: boolean;
  startY: number;
  lastY: number;
  lastT: number;
  velocity: number; // px/ms, positive is down
}

interface BottomSheetProps {
  open: boolean;
  /** Asked to close (dragged away, backdrop tapped, Esc, the cross). The parent flips `open`. */
  onClose: () => void;
  children: ReactNode;
  /** Shown at the top, next to the cross; it does not scroll away */
  title?: string;
  /** Named for screen readers when there is no title */
  ariaLabel?: string;
  /** Pinned under the scrolling body: the buttons that apply what was chosen */
  footer?: ReactNode;
}

/**
 * A sheet that rises from the bottom over whatever screen is open, without
 * changing the route, and is dragged away with a finger. For anything that
 * used to be a page you only pass through: plans, a short form, a choice.
 */
export function BottomSheet({ open, onClose, children, title, ariaLabel, footer }: BottomSheetProps) {
  // Stays mounted through the exit animation, then unmounts
  const [mounted, setMounted] = useState(open);
  const sheetRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState>({ mode: "idle", fromGrabber: false, startY: 0, lastY: 0, lastT: 0, velocity: 0 });
  const exitTimerRef = useRef(0);

  // Entering and leaving
  useEffect(() => {
    if (open) {
      window.clearTimeout(exitTimerRef.current);
      setMounted(true);
      return;
    }
    if (!mounted) return;
    // Leaves from wherever it is, mid-drag included
    const sheet = sheetRef.current;
    const backdrop = backdropRef.current;
    if (sheet) {
      sheet.style.transition = SLIDE;
      sheet.style.transform = "translate3d(0, 105%, 0)";
    }
    if (backdrop) {
      backdrop.style.transition = FADE;
      backdrop.style.opacity = "0";
    }
    exitTimerRef.current = window.setTimeout(() => setMounted(false), EXIT_MS);
    return () => window.clearTimeout(exitTimerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // It mounts below the screen (the inline style in the markup) and rises on the next frame
  useEffect(() => {
    if (!mounted || !open) return;
    const sheet = sheetRef.current;
    const backdrop = backdropRef.current;
    if (!sheet || !backdrop) return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        sheet.style.transition = SLIDE;
        sheet.style.transform = "translate3d(0, 0, 0)";
        backdrop.style.transition = FADE;
        backdrop.style.opacity = "1";
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
    };
  }, [mounted, open]);

  // The page under the sheet does not scroll; Esc closes
  useEffect(() => {
    if (!mounted) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [mounted, onClose]);

  // Native scrolling is held off only while the sheet itself is being dragged
  useEffect(() => {
    if (!mounted) return;
    const el = sheetRef.current;
    if (!el) return;
    const onTouchMove = (ev: TouchEvent) => {
      if (dragRef.current.mode === "drag") ev.preventDefault();
    };
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => el.removeEventListener("touchmove", onTouchMove);
  }, [mounted]);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const d = dragRef.current;
    d.mode = "maybe";
    const target = e.target as HTMLElement;
    d.fromGrabber = !!target.closest("[data-sheet-grabber]");
    // A finger in a text field moves the caret or selects, and the pinned buttons are for pressing
    if (!d.fromGrabber && target.closest("input, textarea, [data-sheet-footer]")) {
      d.mode = "idle";
      return;
    }
    d.startY = e.clientY;
    d.lastY = e.clientY;
    d.lastT = performance.now();
    d.velocity = 0;
  }, []);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    const d = dragRef.current;
    if (d.mode === "idle") return;
    const sheet = sheetRef.current;
    const backdrop = backdropRef.current;
    if (!sheet || !backdrop) return;

    const dy = e.clientY - d.startY;
    if (d.mode === "maybe") {
      if (d.fromGrabber) {
        if (Math.abs(dy) < 2) return; // a tremble, not a drag yet
      } else {
        const scrolledToTop = (bodyRef.current?.scrollTop ?? 0) <= 0;
        if (dy > COMMIT_SLOP && scrolledToTop) {
          // the sheet takes it, below
        } else if (Math.abs(dy) > COMMIT_SLOP) {
          d.mode = "idle"; // the body is scrolling, or the finger goes up: leave it to the browser
          return;
        } else {
          return;
        }
      }
      d.mode = "drag";
      d.startY = e.clientY - Math.max(0, dy); // so it does not jump by the slop
      try {
        sheet.setPointerCapture(e.pointerId);
      } catch {
        /* the pointer is already gone */
      }
      sheet.style.transition = "none";
      backdrop.style.transition = "none";
    }

    const offset = e.clientY - d.startY;
    // Down follows the finger; up past rest gives less and less
    const y = offset >= 0 ? offset : -Math.pow(-offset, 0.72);
    sheet.style.transform = `translate3d(0, ${y.toFixed(1)}px, 0)`;
    const h = sheet.offsetHeight || 1;
    backdrop.style.opacity = String(Math.min(1, Math.max(0.15, 1 - Math.max(0, offset) / h)));

    const now = performance.now();
    const dt = now - d.lastT;
    if (dt > 0) d.velocity = 0.75 * ((e.clientY - d.lastY) / dt) + 0.25 * d.velocity;
    d.lastY = e.clientY;
    d.lastT = now;
  }, []);

  const onPointerEnd = useCallback(
    (e: React.PointerEvent) => {
      const d = dragRef.current;
      if (d.mode !== "drag") {
        d.mode = "idle";
        return;
      }
      d.mode = "idle";
      const sheet = sheetRef.current;
      const backdrop = backdropRef.current;
      if (!sheet) return;
      try {
        sheet.releasePointerCapture(e.pointerId);
      } catch {
        /* no-op */
      }
      const offset = e.clientY - d.startY;
      const h = sheet.offsetHeight || 1;
      // Speed counts only if the finger was still moving at the lift: a drag that stops and lets go is a hold
      const releaseVelocity = performance.now() - d.lastT > 100 ? 0 : d.velocity;
      if (offset > h * CLOSE_RATIO || releaseVelocity > FLICK_VELOCITY) {
        onClose(); // the exit effect takes it from where it is
        return;
      }
      sheet.style.transition = SPRING;
      sheet.style.transform = "translate3d(0, 0, 0)";
      if (backdrop) {
        backdrop.style.transition = FADE;
        backdrop.style.opacity = "1";
      }
    },
    [onClose],
  );

  if (!mounted) return null;

  return createPortal(
    <div className={styles.layer} role="dialog" aria-modal="true" aria-label={title ?? ariaLabel}>
      <div ref={backdropRef} className={styles.backdrop} style={{ opacity: 0 }} onClick={onClose} />
      <div
        ref={sheetRef}
        className={styles.sheet}
        style={{ transform: "translate3d(0, 105%, 0)" }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
      >
        <div className={styles.grabberZone} data-sheet-grabber="">
          <span className={styles.grabber} />
        </div>
        <div className={styles.head} data-sheet-grabber="">
          {title && <h2 className={styles.title}>{title}</h2>}
          <button type="button" className={styles.close} onClick={onClose} aria-label="Close">
            <X size={16} weight="bold" />
          </button>
        </div>
        <div ref={bodyRef} className={`${styles.body} ${footer ? styles.bodyWithFooter : ""}`}>
          {children}
        </div>
        {footer && (
          <div className={styles.footer} data-sheet-footer="">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
