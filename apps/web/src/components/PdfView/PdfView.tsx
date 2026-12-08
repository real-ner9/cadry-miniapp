import { useEffect, useRef, useState, type ReactNode } from "react";

import styles from "./PdfView.module.scss";

// More pages than any resume has; a guard against a huge file on a phone.
const MAX_PAGES = 12;
// Canvases are drawn at least this wide so small print stays sharp.
const MIN_PIXEL_WIDTH = 1200;

interface PdfViewProps {
  url: string;
  /** Shown instead of the pages when the file can't be drawn. */
  fallback?: ReactNode;
}

/** Draws a PDF's pages as they look in the file. pdf.js loads on first use. */
export function PdfView({ url, fallback = null }: PdfViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  // A4 on a phone is small print: a tap enlarges the pages, a second tap fits them back.
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let cancelled = false;
    let destroy: (() => void) | undefined;
    setState("loading");
    el.replaceChildren();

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
      const width = Math.max(el.clientWidth * Math.min(window.devicePixelRatio || 1, 3), MIN_PIXEL_WIDTH);

      for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
        const page = await doc.getPage(n);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: width / base.width });
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        canvas.className = styles.page;
        el.appendChild(canvas);
        await page.render({ canvas, viewport }).promise;
        if (cancelled) return;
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

  if (state === "failed") return <>{fallback}</>;

  return (
    <div className={styles.pdf}>
      {state === "loading" && <div className={styles.skeleton} aria-hidden="true" />}
      <div
        ref={host}
        className={`${styles.pages} ${zoomed ? styles.zoomed : ""}`}
        hidden={state === "loading"}
        onClick={() => setZoomed((z) => !z)}
        data-testid="pdf-pages"
      />
    </div>
  );
}
