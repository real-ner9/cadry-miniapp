import { createHash } from "crypto";
import type { EmbeddingSourceType } from "./types.js";

/**
 * Builds searchable text content from a database entity.
 * Returns the text and a hash to avoid recomputing embeddings for unchanged content.
 */
export function buildContent(
  sourceType: EmbeddingSourceType,
  entity: Record<string, any>,
): { text: string; hash: string } {
  let text: string;

  switch (sourceType) {
    case "user":
      text = [
        entity.name,
        entity.title,
        entity.bio,
        entity.location,
        entity.skills?.join(", "),
        entity.resumeText,
        entity.availability,
      ]
        .filter(Boolean)
        .join(" | ");
      break;

    case "vacancy":
      text = [entity.title, entity.description, entity.type, entity.location].filter(Boolean).join(" | ");
      break;

    default:
      text = "";
  }

  // Truncate to ~8000 tokens (~32k chars) to stay within model limits
  text = text.slice(0, 32000);

  const hash = createHash("sha256").update(text).digest("hex").slice(0, 16);

  return { text, hash };
}
