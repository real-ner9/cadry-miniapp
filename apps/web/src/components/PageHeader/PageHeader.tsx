import type { ReactNode } from "react";
import { useHideOnScroll } from "@/hooks/useHideOnScroll";
import styles from "./PageHeader.module.scss";

interface PageHeaderProps {
  /**
   * How the header is positioned.
   * - `"sticky"` (default): sticks to the top of its scroll container —
   *   good for page-level back bars (VacancyDetail, MyProfile).
   * - `"fixed"`: pinned to the viewport — good for app-level bars
   *   (MobileHeader, Search tabs).
   */
  position?: "fixed" | "sticky";
  /**
   * Slide the header up on scroll-down, back in on scroll-up. Only
   * meaningful with `position="fixed"`.
   *
   * - `true`: standard show-on-scroll-up behavior.
   * - `"top-only"`: header only reappears when scrolled to the very top.
   */
  autoHide?: boolean | "top-only";
  /**
   * Behavior on desktop (width > $bpTablet).
   * - `"positioned"` (default): same positioning as mobile.
   * - `"inline"`: drop fixed/sticky and render inline (Search on desktop).
   * - `"hidden"`: `display: none` (MobileHeader / EditProfile on desktop).
   */
  desktop?: "positioned" | "inline" | "hidden";
  /** Legacy convenience: render this string as the center title. */
  title?: string;
  /** Left slot — typically a back or action icon button. */
  left?: ReactNode;
  /** Center slot — title text, logo, or a full-width tab bar (SwipeTabs.Bar). */
  center?: ReactNode;
  /** Right slot — typically a menu, notifications, or save button. */
  right?: ReactNode;
  /**
   * Optional full-width strip rendered directly under the main row,
   * inside the same header chrome — use for search inputs or secondary
   * controls that should sit flush against the tabs with no gap.
   */
  bottom?: ReactNode;
  /** Extra class on the root element (for page-specific overrides). */
  className?: string;
}

/**
 * Unified top bar used by MobileHeader, VacancyDetail, MyProfile (other
 * user view), Search, and EditProfile. Provides a 3-slot flex layout, sticky
 * or fixed positioning, safe-area handling, and optional hide-on-scroll —
 * so every page-level header behaves identically.
 */
export function PageHeader({
  position = "sticky",
  autoHide = false,
  desktop = "positioned",
  title,
  left,
  center,
  right,
  bottom,
  className,
}: PageHeaderProps) {
  // Hook is always called (rules of hooks). Its result is only used when
  // autoHide is truthy — perf cost is a single rAF-throttled listener.
  const scrollHidden = useHideOnScroll(80, 6, autoHide === "top-only");
  const hidden = !!autoHide && scrollHidden;

  const centerNode =
    center ?? (title ? <span className={styles.title}>{title}</span> : null);

  // If neither side slot is used, render the center at full width (no
  // 40px spacers, no horizontal padding) — lets pages like Search use
  // the header as a plain tab bar container.
  const hasSlots = left !== undefined || right !== undefined;

  const classes = [
    styles.header,
    position === "fixed" ? styles.fixed : styles.sticky,
    hidden && (position === "sticky" ? styles.stickyHidden : styles.hidden),
    desktop === "inline" && styles.desktopInline,
    desktop === "hidden" && styles.desktopHidden,
    !hasSlots && styles.noSlots,
    className,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <header className={classes}>
      <div className={styles.row}>
        {hasSlots && <div className={styles.slot}>{left}</div>}
        <div className={styles.center}>{centerNode}</div>
        {hasSlots && <div className={styles.slot}>{right}</div>}
      </div>
      {bottom && <div className={styles.bottomRow}>{bottom}</div>}
    </header>
  );
}

/** Pre-styled square icon button for PageHeader left/right slots. */
PageHeader.IconButton = function IconButton({
  onClick,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button className={styles.iconBtn} onClick={onClick} {...rest}>
      {children}
    </button>
  );
};

/** Pre-styled text button (e.g. "Save") for PageHeader left/right slots. */
PageHeader.TextButton = function TextButton({
  onClick,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button className={styles.textBtn} onClick={onClick} {...rest}>
      {children}
    </button>
  );
};
