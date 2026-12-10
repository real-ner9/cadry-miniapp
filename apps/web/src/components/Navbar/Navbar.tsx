import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookmarkSimple, Briefcase, MagnifyingGlass, User } from "@phosphor-icons/react";
import { hapticFeedback } from "@tma.js/sdk-react";
import { NAV_PATHS, navIndex } from "@/lib/tabNav";
import { slide } from "@/lib/screenSlide";
import styles from "./Navbar.module.scss";

const ITEMS = [
  { label: "nav.search", Icon: MagnifyingGlass, activeWeight: "bold" },
  { label: "nav.jobs", Icon: Briefcase, activeWeight: "fill" },
  { label: "nav.shortlist", Icon: BookmarkSimple, activeWeight: "fill" },
  { label: "nav.profile", Icon: User, activeWeight: "fill" },
] as const;

/** How far a finger moves before a press on the bar is a drag, not a tap */
const DRAG_START = 6;

function tick() {
  try {
    if (hapticFeedback.selectionChanged.isAvailable()) hapticFeedback.selectionChanged();
  } catch {
    // Outside Telegram there is nothing to buzz
  }
}

/**
 * The tab bar. A highlight sits under the current item; press the bar and drag,
 * and the highlight goes with the finger, lighting up the item under it, and
 * letting go opens that one. Screens change with a slide in the direction of
 * the item (lib/screenSlide). A tap on the item already open scrolls to the top.
 */
export function Navbar() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const active = navIndex(pathname);
  const barRef = useRef<HTMLElement>(null);
  const press = useRef<{ x: number; id: number; dragging: boolean } | null>(null);
  /** While the finger drags: where it is along the bar (0..1 of an item's width from the left) and the item under it */
  const [drag, setDrag] = useState<{ at: number; over: number } | null>(null);

  const go = (index: number) => {
    const from = navIndex(pathname);
    const path = NAV_PATHS[index];
    if (index === from && pathname === path) {
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    // From a page inside a tab, its own tab is "back"
    slide(index > from ? 1 : -1, () => navigate(path));
  };

  const locate = (clientX: number) => {
    const box = barRef.current!.getBoundingClientRect();
    const at = Math.min(ITEMS.length - 0.5, Math.max(0.5, ((clientX - box.left) / box.width) * ITEMS.length));
    return { at, over: Math.min(ITEMS.length - 1, Math.floor(at)) };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    press.current = { x: e.clientX, id: e.pointerId, dragging: false };
    barRef.current?.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    if (!p.dragging && Math.abs(e.clientX - p.x) < DRAG_START) return;
    p.dragging = true;
    const next = locate(e.clientX);
    if (next.over !== drag?.over) tick();
    setDrag(next);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    press.current = null;
    setDrag(null);
    go(locate(e.clientX).over);
  };
  const onPointerCancel = () => {
    press.current = null;
    setDrag(null);
  };

  // A drag that ends off the bar still has to let go of the highlight
  useEffect(() => {
    if (!drag) return;
    const stop = () => {
      if (!press.current) setDrag(null);
    };
    window.addEventListener("blur", stop);
    return () => window.removeEventListener("blur", stop);
  }, [drag]);

  const lit = drag ? drag.over : active;
  const pillAt = drag ? drag.at : active + 0.5;

  return (
    <nav
      ref={barRef}
      className={`${styles.bottomNav} ${drag ? styles.dragging : ""}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      {lit >= 0 && <span className={styles.pill} style={{ left: `${(pillAt / ITEMS.length) * 100}%` }} aria-hidden="true" />}
      {ITEMS.map(({ label, Icon, activeWeight }, i) => (
        <NavLink
          key={label}
          to={NAV_PATHS[i]}
          end={i === 0}
          className={styles.bottomTab}
          aria-label={t(label)}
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
