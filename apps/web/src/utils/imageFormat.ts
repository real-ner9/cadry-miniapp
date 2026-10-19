/**
 * Pick the cheapest-to-encode image format for the current platform.
 *
 * WebP compresses better than JPEG, but iOS Safari encodes WebP via
 * `canvas.toBlob` ~2-4x slower than JPEG (no hardware path). For
 * thumbnails, covers, and filmstrip frames — where the file is small
 * and visual fidelity at q=0.85 is indistinguishable — the size delta
 * doesn't matter. Shaving encode latency on mobile is worth more.
 *
 * Used by the reels create flow:
 *  - ReelPreviewPlayer.captureFrame (cover capture on Share/Done)
 *  - ReelPreviewPlayer's internal filmstrip extraction (editor mode)
 */

// iPadOS 13+ reports as "Mac" with touch points — check both UA and
// the iPad-on-desktop-UA quirk.
function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  if (/iPad|iPhone|iPod/.test(navigator.userAgent)) return true;
  return (
    navigator.platform === "MacIntel" &&
    typeof navigator.maxTouchPoints === "number" &&
    navigator.maxTouchPoints > 1
  );
}

export function fastImageFormat(): { type: string; quality: number } {
  return isIOS()
    ? { type: "image/jpeg", quality: 0.85 }
    : { type: "image/webp", quality: 0.85 };
}
