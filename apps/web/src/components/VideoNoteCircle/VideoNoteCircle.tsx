import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Play, SpeakerSimpleSlash } from "@phosphor-icons/react";
import styles from "./VideoNoteCircle.module.scss";

interface VideoNoteCircleProps {
  src: string;
  poster?: string | null;
  size?: "sm" | "md" | "lg";
  /** Play muted in a loop until tapped (profile header). */
  autoPlay?: boolean;
  className?: string;
}

/** Only one note has sound at a time: the one that starts tells the others to go quiet. */
const SOUND_EVENT = "cadry:video-note-sound";
/** A finger that travels further than this is scrubbing, not tapping. */
const DRAG_PX = 8;
/** The progress ring sits a little inside the edge, as in Telegram (viewBox units, the circle is 100 wide). */
const RING_R = 46.5;

function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * A Telegram video note (кружок), behaving as it does in Telegram: it loops
 * silently; a tap starts it from the beginning with sound, grows it and draws
 * the progress ring around its edge; another tap pauses; a finger dragged
 * around the circle rewinds, the top being the start; at the end it goes back
 * to the silent loop.
 */
export function VideoNoteCircle({ src, poster, size = "lg", autoPlay = true, className }: VideoNoteCircleProps) {
  const { t } = useTranslation();
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const arcRef = useRef<SVGCircleElement>(null);
  const thumbRef = useRef<SVGCircleElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const [length, setLength] = useState(0);
  const [active, setActive] = useState(false);
  const [paused, setPaused] = useState(false);
  // The gesture in progress; kept out of state so moving a finger renders nothing
  const drag = useRef<{ x: number; y: number; scrubbing: boolean; wasPlaying: boolean; progress: number } | null>(null);
  const seekTo = useRef<number | null>(null);

  const quiet = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = true;
    v.loop = true;
    if (autoPlay) void v.play().catch(() => {});
    else {
      v.pause();
      v.currentTime = 0;
    }
    setActive(false);
    setPaused(false);
  }, [autoPlay]);

  const start = () => {
    const v = videoRef.current;
    if (!v) return;
    window.dispatchEvent(new CustomEvent(SOUND_EVENT, { detail: id }));
    // Pausing before the rewind is what keeps iOS from freezing the clip after a few frames
    v.pause();
    v.loop = false;
    v.muted = false;
    v.currentTime = 0;
    void v.play().catch(() => {});
    setActive(true);
    setPaused(false);
  };

  const togglePause = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) void v.play().catch(() => {});
    else v.pause();
    setPaused(v.paused);
  };

  useEffect(() => {
    const onOther = (e: Event) => (e as CustomEvent<string>).detail !== id && quiet();
    window.addEventListener(SOUND_EVENT, onOther);
    return () => window.removeEventListener(SOUND_EVENT, onOther);
  }, [id, quiet]);

  // The ring and the clock follow the video frame by frame, straight in the DOM
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v) {
        if (seekTo.current != null && !v.seeking) {
          v.currentTime = seekTo.current;
          seekTo.current = null;
        }
        const total = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
        const at = drag.current?.scrubbing ? drag.current.progress * total : v.currentTime;
        const progress = total ? Math.min(1, at / total) : 0;
        if (arcRef.current) arcRef.current.style.strokeDashoffset = String(1 - progress);
        // the dot on the ring shows where a finger can grab it: while paused or rewinding
        if (thumbRef.current) {
          thumbRef.current.setAttribute("cx", String(50 + RING_R * Math.cos(2 * Math.PI * progress)));
          thumbRef.current.setAttribute("cy", String(50 + RING_R * Math.sin(2 * Math.PI * progress)));
          thumbRef.current.style.opacity = v.paused ? "1" : "0";
        }
        if (timeRef.current) timeRef.current.textContent = clock(at);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active]);

  /** Where on the circle the finger is: 0 at the top, growing clockwise to 1. */
  const progressAt = (x: number, y: number): number => {
    const box = rootRef.current!.getBoundingClientRect();
    const angle = Math.atan2(x - (box.left + box.width / 2), box.top + box.height / 2 - y);
    return (angle < 0 ? angle + 2 * Math.PI : angle) / (2 * Math.PI);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const v = videoRef.current;
    drag.current = { x: e.clientX, y: e.clientY, scrubbing: false, wasPlaying: !!v && !v.paused, progress: 0 };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const v = videoRef.current;
    if (!d || !v || !active) return;
    if (!d.scrubbing) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_PX) return;
      d.scrubbing = true;
      d.progress = Number.isFinite(v.duration) && v.duration > 0 ? v.currentTime / v.duration : 0;
      rootRef.current?.setPointerCapture(e.pointerId);
      v.pause();
    }
    let next = progressAt(e.clientX, e.clientY);
    // Crossing the top doesn't jump between the end and the start
    if (d.progress > 0.75 && next < 0.25) next = 1;
    else if (d.progress < 0.25 && next > 0.75) next = 0;
    d.progress = next;
    if (Number.isFinite(v.duration)) seekTo.current = Math.min(v.duration - 0.05, next * v.duration);
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.scrubbing) {
      const v = videoRef.current;
      if (v && seekTo.current != null) {
        v.currentTime = seekTo.current;
        seekTo.current = null;
      }
      if (d.wasPlaying) void v?.play().catch(() => {});
      return;
    }
    if (active) togglePause();
    else start();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    if (active) togglePause();
    else start();
  };

  return (
    <div
      ref={rootRef}
      role="button"
      tabIndex={0}
      className={[styles.circle, styles[size], active ? styles.active : "", className].filter(Boolean).join(" ")}
      data-no-swipe=""
      aria-label={t(active ? (paused ? "videoNote.play" : "videoNote.pause") : "videoNote.sound")}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={onKeyDown}
    >
      <span className={styles.clip}>
        <video
          ref={videoRef}
          className={styles.video}
          src={src}
          poster={poster ?? undefined}
          autoPlay={autoPlay}
          muted
          loop
          playsInline
          preload="auto"
          disablePictureInPicture
          onEnded={quiet}
          onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setLength(e.currentTarget.duration)}
        />
      </span>
      <svg className={styles.ring} viewBox="0 0 100 100" aria-hidden="true">
        <circle ref={arcRef} className={styles.arc} cx="50" cy="50" r={RING_R} pathLength={1} />
        <circle ref={thumbRef} className={styles.thumb} cx={50 + RING_R} cy="50" r="2.6" />
      </svg>
      {active ? (
        <>
          {paused && (
            <span className={styles.play}>
              <Play weight="fill" />
            </span>
          )}
          <span className={styles.badge}>
            <span ref={timeRef} />
          </span>
        </>
      ) : (
        <span className={styles.badge}>
          {length > 0 && <span>{clock(length)}</span>}
          <SpeakerSimpleSlash weight="fill" />
        </span>
      )}
    </div>
  );
}
