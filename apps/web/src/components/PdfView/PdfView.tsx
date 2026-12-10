import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Minus, Plus } from "@phosphor-icons/react";

import styles from "./PdfView.module.scss";

// More pages than any resume has; a guard against a huge file on a phone.
const MAX_PAGES = 12;
// Pages are drawn this wide so the print stays sharp when zoomed in.
const PIXEL_WIDTH = 1800;
const MAX_ZOOM = 4;
const TAP_ZOOM = 2.2;

interface PdfViewProps {
  url: string;
  /** Shown instead of the pages when the file can't be drawn. */
  fallback?: ReactNode;
}

/**
 * Draws a PDF's pages as they look in the file, the way a phone PDF viewer
 * does: fitted to the width with the blank side margins cut off, pinch or
 * double tap to zoom. pdf.js loads on first use.
 */
export function PdfView({ url, fallback = null }: PdfViewProps) {
  const { t } = useTranslation();
  const scroller = useRef<HTMLDivElement>(null);
  const pages = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(1);
  const [zoom, setZoomState] = useState(1);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");

  // Zooms around a point on the screen so what is under the fingers stays there.
  const zoomAt = (next: number, clientX?: number, clientY?: number) => {
    const box = scroller.current;
    const el = pages.current;
    if (!box || !el) return;
    next = Math.min(MAX_ZOOM, Math.max(1, next));
    const before = el.getBoundingClientRect();
    const frame = box.getBoundingClientRect();
    const x = clientX ?? frame.left + frame.width / 2;
    const y = clientY ?? Math.min(Math.max(window.innerHeight / 2, before.top), before.bottom);
    const fx = (x - before.left) / before.width;
    const fy = (y - before.top) / before.height;
    el.style.width = `${next * 100}%`;
    zoomRef.current = next;
    const after = el.getBoundingClientRect();
    box.scrollLeft = fx * after.width - (x - frame.left);
    const dy = after.top + fy * after.height - y;
    const parent = scrollParent(box);
    if (parent) parent.scrollTop += dy;
    else window.scrollBy(0, dy);
    setZoomState(next);
  };

  useEffect(() => {
    const el = pages.current;
    const box = scroller.current;
    if (!el || !box) return;
    let cancelled = false;
    let destroy: (() => void) | undefined;
    setState("loading");
    el.replaceChildren();
    el.style.width = "100%";
    zoomRef.current = 1;
    setZoomState(1);

    (async () => {
      const [pdfjs, worker] = await Promise.all([
        import("pdfjs-dist/legacy/build/pdf.mjs"),
        import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
      ]);
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      const task = pdfjs.getDocument({
        url,
        cMapUrl: "/pdfjs/cmaps/",
        standardFontDataUrl: "/pdfjs/standard_fonts/",
        wasmUrl: "/pdfjs/wasm/",
        iccUrl: "/pdfjs/iccs/",
      });
      destroy = () => void task.destroy();
      const doc = await task.promise;

      for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
        const page = await doc.getPage(n);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: PIXEL_WIDTH / base.width });
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        await page.render({ canvas, viewport }).promise;
        if (cancelled) return;

        const sheet = document.createElement("div");
        sheet.className = styles.sheet;
        const { left, right } = blankSides(canvas);
        const kept = 1 - left - right;
        sheet.style.aspectRatio = `${canvas.width * kept} / ${canvas.height}`;
        canvas.style.width = `${100 / kept}%`;
        canvas.style.marginLeft = `${(-left / kept) * 100}%`;
        sheet.appendChild(canvas);
        el.appendChild(sheet);
        if (n === 1) setState("ready");
      }
    })().catch(() => {
      if (!cancelled) setState("failed");
    });

    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [url]);

  // Pinch and double tap. The page forbids the browser's own zoom, so it is done here.
  useEffect(() => {
    const box = scroller.current;
    if (!box) return;
    let pinch: { dist: number; zoom: number } | null = null;
    let lastTap = { time: 0, x: 0, y: 0 };
    const spread = (e: TouchEvent) =>
      Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);

    const onStart = (e: TouchEvent) => {
      if (e.touches.length === 2) pinch = { dist: spread(e), zoom: zoomRef.current };
    };
    const onMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const x = (e.touches[0].clientX + e.touches[1].clientX) / 2;
      const y = (e.touches[0].clientY + e.touches[1].clientY) / 2;
      zoomAt(pinch.zoom * (spread(e) / pinch.dist), x, y);
    };
    const onEnd = (e: TouchEvent) => {
      if (pinch) {
        if (e.touches.length < 2) pinch = null;
        lastTap.time = 0;
        return;
      }
      const touch = e.changedTouches[0];
      const now = Date.now();
      const near = Math.hypot(touch.clientX - lastTap.x, touch.clientY - lastTap.y) < 30;
      if (now - lastTap.time < 300 && near) {
        e.preventDefault();
        zoomAt(zoomRef.current > 1.05 ? 1 : TAP_ZOOM, touch.clientX, touch.clientY);
        lastTap.time = 0;
      } else {
        lastTap = { time: now, x: touch.clientX, y: touch.clientY };
      }
    };
    const onDouble = (e: MouseEvent) => zoomAt(zoomRef.current > 1.05 ? 1 : TAP_ZOOM, e.clientX, e.clientY);
    const stop = (e: Event) => e.preventDefault();

    box.addEventListener("touchstart", onStart, { passive: true });
    box.addEventListener("touchmove", onMove, { passive: false });
    box.addEventListener("touchend", onEnd);
    box.addEventListener("touchcancel", onEnd);
    box.addEventListener("dblclick", onDouble);
    box.addEventListener("gesturestart", stop);
    return () => {
      box.removeEventListener("touchstart", onStart);
      box.removeEventListener("touchmove", onMove);
      box.removeEventListener("touchend", onEnd);
      box.removeEventListener("touchcancel", onEnd);
      box.removeEventListener("dblclick", onDouble);
      box.removeEventListener("gesturestart", stop);
    };
    // zoomAt only touches refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (state === "failed") return <>{fallback}</>;

  return (
    <div className={styles.pdf}>
      {state === "loading" && <PdfLoader label={t("resume.opening")} />}
      <div ref={scroller} className={styles.scroller} hidden={state === "loading"} data-no-swipe="">
        <div ref={pages} className={styles.pages} data-testid="pdf-pages" />
      </div>
      {state === "ready" && (
        <div className={styles.zoomBar}>
          <button type="button" onClick={() => zoomAt(zoom - 0.5)} disabled={zoom <= 1} aria-label={t("resume.zoomOut")}>
            <Minus size={16} weight="bold" />
          </button>
          <span className={styles.zoomValue}>{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => zoomAt(zoom + 0.5)}
            disabled={zoom >= MAX_ZOOM}
            aria-label={t("resume.zoomIn")}
          >
            <Plus size={16} weight="bold" />
          </button>
        </div>
      )}
    </div>
  );
}

// A sheet of paper being read: lines that shimmer and a light running down it.
const LINES = [0, 46, 70, 0, 28, 96, 92, 84, 0, 34, 94, 88, 97, 62, 0, 30, 90, 95, 74];

function PdfLoader({ label }: { label: string }) {
  return (
    <div className={styles.loader} role="status">
      <div className={styles.paper} aria-hidden="true">
        {LINES.map((w, i) =>
          w === 0 ? (
            <span key={i} className={styles.gap} />
          ) : (
            <span
              key={i}
              className={`${styles.line} ${i < 3 ? styles.centre : ""} ${LINES[i - 1] === 0 && i > 3 ? styles.heading : ""}`}
              style={{ width: `${w}%`, animationDelay: `${i * 70}ms` }}
            />
          ),
        )}
        <span className={styles.beam} />
      </div>
      <p className={styles.caption}>{label}</p>
    </div>
  );
}

/**
 * How much of the page's width is blank on each side, as fractions. A small
 * strip is kept so the text doesn't touch the edge. Pages with a coloured
 * column or background reach the edge and are left whole.
 */
function blankSides(canvas: HTMLCanvasElement): { left: number; right: number } {
  const none = { left: 0, right: 0 };
  const ctx = canvas.getContext("2d");
  if (!ctx) return none;
  const { width, height } = canvas;
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, width, height).data;
  } catch {
    return none;
  }
  const inked = (i: number) => data[i + 3] > 16 && (data[i] < 240 || data[i + 1] < 240 || data[i + 2] < 240);
  let first = width;
  let last = -1;
  for (let y = 0; y < height; y += 3) {
    const row = y * width * 4;
    for (let x = 0; x < first; x++) {
      if (inked(row + x * 4)) {
        first = x;
        break;
      }
    }
    for (let x = width - 1; x > last; x--) {
      if (inked(row + x * 4)) {
        last = x;
        break;
      }
    }
  }
  if (last < first) return none;
  const keep = width * 0.025;
  const left = Math.max(0, first - keep) / width;
  const right = Math.max(0, width - 1 - last - keep) / width;
  return left + right < 0.04 ? none : { left, right };
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
    const { overflowY } = getComputedStyle(p);
    if ((overflowY === "auto" || overflowY === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}
