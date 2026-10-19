import { useRef, useState } from "react";
import { SpeakerSimpleHigh, SpeakerSimpleSlash } from "@phosphor-icons/react";
import styles from "./VideoNoteCircle.module.scss";

interface VideoNoteCircleProps {
  src: string;
  poster?: string | null;
  size?: "sm" | "md" | "lg";
  /** Autoplay muted in a loop (profile header). Tap toggles sound. */
  autoPlay?: boolean;
  className?: string;
}

/**
 * Round video player for Telegram video notes (кружок). Mirrors how
 * Telegram shows them: circular, looping, muted until tapped.
 */
export function VideoNoteCircle({ src, poster, size = "lg", autoPlay = true, className }: VideoNoteCircleProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);
  const [playing, setPlaying] = useState(autoPlay);

  const toggle = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.muted = false;
      setMuted(false);
      void v.play();
      setPlaying(true);
    } else if (muted) {
      v.muted = false;
      setMuted(false);
    } else {
      v.pause();
      setPlaying(false);
    }
  };

  return (
    <button
      type="button"
      className={[styles.circle, styles[size], className].filter(Boolean).join(" ")}
      onClick={toggle}
      aria-label={muted ? "Unmute video note" : "Pause video note"}
    >
      <video
        ref={videoRef}
        className={styles.video}
        src={src}
        poster={poster ?? undefined}
        autoPlay={autoPlay}
        muted
        loop
        playsInline
        preload="metadata"
      />
      <span className={`${styles.badge} ${!muted ? styles.badgeActive : ""}`}>
        {muted || !playing ? <SpeakerSimpleSlash size={14} weight="fill" /> : <SpeakerSimpleHigh size={14} weight="fill" />}
      </span>
    </button>
  );
}
