export type EmbeddingSourceType = "user" | "vacancy";

export interface EmbeddingProvider {
  generateEmbedding(text: string): Promise<number[]>;
  generateEmbeddings(texts: string[]): Promise<number[][]>;
  readonly dimensions: number;
}

export interface SimilarityResult {
  sourceType: EmbeddingSourceType;
  sourceId: string;
  similarity: number;
  metadata: Record<string, unknown>;
}
