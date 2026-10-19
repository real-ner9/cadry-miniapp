export type {
  EmbeddingProvider,
  EmbeddingSourceType,
  SimilarityResult,
} from "./types.js";
export { OpenAIEmbeddingProvider } from "./openaiProvider.js";
export { EmbeddingStore } from "./embeddingStore.js";
export { buildContent } from "./contentBuilder.js";

import { pool } from "../db.js";
import { OpenAIEmbeddingProvider } from "./openaiProvider.js";
import { EmbeddingStore } from "./embeddingStore.js";

let _store: EmbeddingStore | null = null;

/**
 * Returns a singleton EmbeddingStore, or null if OPENAI_API_KEY is not set.
 * Enables graceful degradation — callers must check for null.
 */
export function getEmbeddingStore(): EmbeddingStore | null {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;

  if (!_store) {
    const provider = new OpenAIEmbeddingProvider(apiKey);
    _store = new EmbeddingStore(pool, provider);
  }
  return _store;
}
