import type { Language } from "@cadry/types";

/**
 * Speech-to-text for video-note answers. Claude takes no audio, so this goes to
 * an OpenAI-compatible transcription endpoint: OpenAI by default, Groq by
 * switching TRANSCRIBE_BASE_URL / TRANSCRIBE_MODEL / TRANSCRIBE_API_KEY.
 */
const apiKey = process.env.TRANSCRIBE_API_KEY || process.env.OPENAI_API_KEY || "";
const baseUrl = (process.env.TRANSCRIBE_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "");
const model = process.env.TRANSCRIBE_MODEL || "gpt-4o-mini-transcribe";

export const isTranscriptionEnabled = () => apiKey.length > 0;

/** Transcript of an mp4 video note, or null when transcription is off or fails */
export async function transcribe(video: Buffer, language: Language): Promise<string | null> {
  if (!isTranscriptionEnabled()) return null;

  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(video)], { type: "video/mp4" }), "answer.mp4");
  form.append("model", model);
  // A language hint stops short answers from being "detected" as another language
  form.append("language", language);
  form.append("response_format", "json");

  try {
    const res = await fetch(`${baseUrl}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      console.error("[transcribe] failed:", res.status, (await res.text()).slice(0, 300));
      return null;
    }
    const json = (await res.json()) as { text?: string };
    return json.text?.trim() ?? null;
  } catch (err) {
    console.error("[transcribe] request error:", err);
    return null;
  }
}
