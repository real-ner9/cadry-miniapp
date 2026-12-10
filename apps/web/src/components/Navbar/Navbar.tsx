import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookmarkSimple, Briefcase, MagnifyingGlass, User } from "@phosphor-icons/react";
import { hapticFeedback } from "@tma.js/sdk-react";
import { NAV_PATHS, isTabPath, navIndex } from "@/lib/tabNav";
import { pager, usePager } from "@/lib/pager";
import styles from "./Navbar.module.scss";

const ITEMS = [
  { label: "nav.search", Icon: MagnifyingGlass, activeWeight: "bold" },
  { label: "nav.jobs", Icon: Briefcase, activeWeight: "fill" },
  { label: "nav.shortlist", Icon: BookmarkSimple, activeWeight: "fill" },
  { label: "nav.profile", Icon: User, activeWeight: "fill" },
] as const;

/** How far a finger moves before a press on the bar is a drag, not a tap */
const DRAG_START = 6;
const SETTLE = "transform 0.3s cubic-bezier(0.32, 0.72, 0, 1)";

function tick() {
  try {
    if (hapticFeedback.selectionChanged.isAvailable()) hapticFeedback.selectionChanged();
  } catch {
    // Outside Telegram there is nothing to buzz
  }
}

/**
 * The tab bar. A highlight sits under the current item and travels with the
 * screens as they are swiped (lib/pager moves it). Press the bar and drag, and
 * the highlight goes with the finger instead, lighting up the item under it;
 * letting go opens that one. A tap on the item already open scrolls it to the top.
 *
 * The highlight is moved by writing its transform, never through React state,
 * so it keeps up with the finger.
 */
export function Navbar() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const paged = usePager((s) => s.mounted);
  const pane = usePager((s) => s.pane);
  const current = paged ? pane : navIndex(pathname);
  const barRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const press = useRef<{ x: number; id: number; dragging: boolean; over: number } | null>(null);
  /** The item under a dragging finger */
  const [over, setOver] = useState<number | null>(null);

  useLayoutEffect(() => {
    pager.register("pill", pillRef.current);
    return () => pager.register("pill", null);
  }, []);
  // On a page inside a tab there is no pager to place the highlight
  useLayoutEffect(() => {
    if (!paged && pillRef.current && current >= 0) pillRef.current.style.transform = `translate3d(${current * 100}%, 0, 0)`;
  }, [paged, current]);

  const go = (index: number) => {
    const path = NAV_PATHS[index];
    if (paged && isTabPath(pathname)) {
      if (index === pager.target().o) {
        // Already here: back to the top of whatever this screen scrolls
        document.querySelectorAll<HTMLElement>("[data-pane][data-active] [data-pane-scroller]").forEach((el) => {
          if (!el.closest("[inert]")) el.scrollTo({ top: 0, behavior: "smooth" });
        });
        return;
      }
      pager.go("o", index);
      return;
    }
    if (pathname === path) window.scrollTo({ top: 0, behavior: "smooth" });
    else navigate(path);
  };

  const locate = (clientX: number) => {
    const box = barRef.current!.getBoundingClientRect();
    const item = box.width / ITEMS.length;
    const centre = Math.min(box.width - item / 2, Math.max(item / 2, clientX - box.left));
    return { left: centre - item / 2, over: Math.min(ITEMS.length - 1, Math.floor(centre / item)) };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    press.current = { x: e.clientX, id: e.pointerId, dragging: false, over: -1 };
    barRef.current?.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = press.current;
    const pill = pillRef.current;
    if (!p || !pill || p.id !== e.pointerId) return;
    if (!p.dragging) {
      if (Math.abs(e.clientX - p.x) < DRAG_START) return;
      p.dragging = true;
      pager.holdPill(true);
      pill.style.transition = "none";
    }
    const at = locate(e.clientX);
    pill.style.transform = `translate3d(${at.left}px, 0, 0)`;
    if (at.over !== p.over) {
      if (p.over >= 0) tick();
      p.over = at.over;
      setOver(at.over);
    }
  };
  const finish = (index: number | null) => {
    const p = press.current;
    press.current = null;
    setOver(null);
    const pill = pillRef.current;
    if (p?.dragging && pill) {
      // From under the finger into its slot; then the pager has it again
      const slot = index ?? Math.max(0, current);
      pill.style.transition = SETTLE;
      pill.style.transform = `translate3d(${slot * 100}%, 0, 0)`;
      window.setTimeout(() => {
        pill.style.transition = "";
        pager.holdPill(false);
      }, 320);
    }
    if (index !== null) go(index);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    if (press.current?.id === e.pointerId) finish(locate(e.clientX).over);
  };
  const onPointerCancel = () => {
    if (press.current) finish(null);
  };

  useEffect(() => () => pager.holdPill(false), []);

  const lit = over ?? current;

  return (
    <nav
      ref={barRef}
      className={`${styles.bottomNav} ${over !== null ? styles.dragging : ""}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <span ref={pillRef} className={`${styles.pill} ${lit < 0 ? styles.pillHidden : ""}`} aria-hidden="true" />
      {ITEMS.map(({ label, Icon, activeWeight }, i) => (
        <NavLink
          key={label}
          to={NAV_PATHS[i]}
          end={i === 0}
          className={styles.bottomTab}
          aria-label={t(label)}
          aria-current={i === current ? "page" : undefined}
          draggable={false}
          // Presses are handled on the bar (a tap and a drag are one gesture there); this is for the keyboard
          onClick={(e) => {
            e.preventDefault();
            if (e.detail === 0) go(i);
          }}
        >
          <div className={`${styles.bottomTabInner} ${i === lit ? styles.bottomActive : ""}`}>
            <Icon size={26} weight={i === lit ? activeWeight : "regular"} />
          </div>
        </NavLink>
      ))}
    </nav>
  );
}
