import { useEffect, useLayoutEffect, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookmarkSimple, Briefcase, MagnifyingGlass, User } from "@phosphor-icons/react";
import { hapticFeedback } from "@tma.js/sdk-react";
import { NAV_PATHS, guessTab, isTabPath } from "@/lib/tabNav";
import { pager, usePager } from "@/lib/pager";
import styles from "./Navbar.module.scss";

const ITEMS = [
  { label: "nav.search", Icon: MagnifyingGlass, activeWeight: "bold" },
  { label: "nav.jobs", Icon: Briefcase, activeWeight: "fill" },
  { label: "nav.shortlist", Icon: BookmarkSimple, activeWeight: "fill" },
  { label: "nav.profile", Icon: User, activeWeight: "fill" },
] as const;

/** How far a finger moves before a press on the bar is a drag, not a tap */
const DRAG_START = 5;
const SETTLE = "transform 0.42s cubic-bezier(0.22, 1.2, 0.36, 1)";

function tick() {
  try {
    if (hapticFeedback.selectionChanged.isAvailable()) hapticFeedback.selectionChanged();
  } catch {
    // Outside Telegram there is nothing to buzz
  }
}

/**
 * The tab bar: a glass capsule floating over the bottom of the screen, with a
 * lens over the current item. The lens travels with the screens as they are
 * swiped (lib/pager moves it). Under a finger it lifts: press the bar, and the
 * lens swells and follows the finger along it, lighting the item beneath; let
 * go and it drops onto that item, which opens. A tap on the item already open
 * scrolls it to the top.
 *
 * None of this goes through React state. The lens is moved by its transform
 * and the lit item is a `data-lit` attribute the styles read, so the bar keeps
 * up with a finger and never re-renders mid-gesture.
 */
export function Navbar() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const paged = usePager((s) => s.mounted);
  const pane = usePager((s) => s.pane);
  const seen = usePager((s) => s.seen);
  // A page inside a tab (a vacancy, someone's profile, settings) keeps the tab it was opened from lit
  const current = paged || (seen && !isTabPath(pathname)) ? pane : guessTab(pathname);
  const barRef = useRef<HTMLElement>(null);
  const lensRef = useRef<HTMLSpanElement>(null);
  const press = useRef<{ x: number; id: number; dragging: boolean; over: number } | null>(null);

  useLayoutEffect(() => {
    pager.register("bar", barRef.current);
    pager.register("lens", lensRef.current);
    return () => {
      pager.register("bar", null);
      pager.register("lens", null);
    };
  }, []);
  // On a page inside a tab there is no pager to place the lens
  useLayoutEffect(() => {
    if (paged) return;
    if (barRef.current) barRef.current.dataset.lit = String(current);
    if (lensRef.current && current >= 0) lensRef.current.style.transform = `translate3d(${current * 100}%, 0, 0)`;
  }, [paged, current]);

  const go = (index: number) => {
    const path = NAV_PATHS[index];
    if (paged && isTabPath(window.location.pathname)) {
      if (index === pager.target() && !pager.busy()) {
        // Already here: back to the top of whatever this screen scrolls
        document.querySelectorAll<HTMLElement>("[data-pane][data-active] [data-pane-scroller]").forEach((el) => {
          if (!el.closest("[data-pane-scroller][inert]")) el.scrollTo({ top: 0, behavior: "smooth" });
        });
        return;
      }
      pager.go(index);
      return;
    }
    if (pathname === path) window.scrollTo({ top: 0, behavior: "smooth" });
    else navigate(path);
  };

  /** Where the lens goes for a finger at clientX: under it, giving a little past either end */
  const locate = (clientX: number) => {
    const box = barRef.current!.getBoundingClientRect();
    const item = box.width / ITEMS.length;
    const x = clientX - box.left;
    const min = item / 2;
    const max = box.width - item / 2;
    const centre = x < min ? min - (min - x) * 0.25 : x > max ? max + (x - max) * 0.25 : x;
    return { left: centre - item / 2, over: Math.min(ITEMS.length - 1, Math.max(0, Math.floor(x / item))) };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    press.current = { x: e.clientX, id: e.pointerId, dragging: false, over: -1 };
    // The lens lifts as soon as the bar is pressed
    barRef.current?.classList.add(styles.pressed);
    try {
      barRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // A pointer that is already gone; the bar still gets its events while the finger is over it
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = press.current;
    const lens = lensRef.current;
    if (!p || !lens || p.id !== e.pointerId) return;
    if (!p.dragging) {
      if (Math.abs(e.clientX - p.x) < DRAG_START) return;
      p.dragging = true;
      pager.holdLens(true);
      lens.style.transition = "none";
    }
    const at = locate(e.clientX);
    lens.style.transform = `translate3d(${at.left}px, 0, 0)`;
    if (at.over !== p.over) {
      if (p.over >= 0) tick();
      p.over = at.over;
      pager.light(at.over);
    }
  };
  const finish = (index: number | null) => {
    const p = press.current;
    press.current = null;
    barRef.current?.classList.remove(styles.pressed);
    const lens = lensRef.current;
    if (p?.dragging && lens) {
      // From under the finger onto its item, with a little bounce; then the pager has it again
      const slot = index ?? Math.max(0, current);
      lens.style.transition = SETTLE;
      lens.style.transform = `translate3d(${slot * 100}%, 0, 0)`;
      pager.light(slot);
      window.setTimeout(() => {
        lens.style.transition = "";
        pager.holdLens(false);
      }, 440);
    }
    if (index !== null) go(index);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (press.current?.id === e.pointerId) finish(locate(e.clientX).over);
  };
  const onPointerCancel = () => {
    if (press.current) finish(null);
  };

  useEffect(() => () => pager.holdLens(false), []);

  return (
    <nav
      ref={barRef}
      className={styles.bar}
      data-lit={current}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <span ref={lensRef} className={styles.lens} aria-hidden="true" />
      {ITEMS.map(({ label, Icon, activeWeight }, i) => (
        <Link
          key={label}
          to={NAV_PATHS[i]}
          className={styles.item}
          aria-label={t(label)}
          aria-current={i === current ? "page" : undefined}
          draggable={false}
          // Presses are handled on the bar (a tap and a drag are one gesture there); this is for the keyboard
          onClick={(e) => {
            e.preventDefault();
            if (e.detail === 0) go(i);
          }}
        >
          {/* Both faces of the icon are there; which shows is decided by the bar's data-lit */}
          <Icon size={26} weight="regular" className={styles.iconOff} />
          <Icon size={26} weight={activeWeight} className={styles.iconOn} />
        </Link>
      ))}
    </nav>
  );
}
