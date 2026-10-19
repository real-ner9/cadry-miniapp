import type { Pool } from "pg";
import type {
  EmbeddingProvider,
  EmbeddingSourceType,
  SimilarityResult,
} from "./types.js";
import { buildContent } from "./contentBuilder.js";

export class EmbeddingStore {
  constructor(
    private pool: Pool,
    private provider: EmbeddingProvider,
  ) {}

  /**
   * Upsert an embedding for a source entity.
   * Skips regeneration if content_hash hasn't changed.
   */
  async upsert(
    sourceType: EmbeddingSourceType,
    sourceId: string,
    entity: Record<string, any>,
    metadata: Record<string, unknown> = {},
  ): Promise<void> {
    const { text, hash } = buildContent(sourceType, entity);
    if (!text.trim()) return;

    // Check if existing embedding has the same hash
    const existing = await this.pool.query(
      `SELECT content_hash FROM search_embeddings WHERE source_type = $1 AND source_id = $2`,
      [sourceType, sourceId],
    );

    if (existing.rows.length > 0 && existing.rows[0].content_hash === hash) {
      return; // Content unchanged, skip
    }

    const embedding = await this.provider.generateEmbedding(text);
    const vectorStr = `[${embedding.join(",")}]`;

    await this.pool.query(
      `INSERT INTO search_embeddings (source_type, source_id, content_hash, embedding, metadata, updated_at)
       VALUES ($1, $2, $3, $4::vector, $5, CURRENT_TIMESTAMP)
       ON CONFLICT (source_type, source_id)
       DO UPDATE SET content_hash = $3, embedding = $4::vector, metadata = $5, updated_at = CURRENT_TIMESTAMP`,
      [sourceType, sourceId, hash, vectorStr, JSON.stringify(metadata)],
    );
  }

  /**
   * Semantic similarity search.
   */
  async search(
    query: string,
    options: {
      sourceTypes?: EmbeddingSourceType[];
      limit?: number;
      minSimilarity?: number;
    } = {},
  ): Promise<SimilarityResult[]> {
    const { sourceTypes, limit = 20, minSimilarity = 0.3 } = options;

    const queryEmbedding = await this.provider.generateEmbedding(query);
    const vectorStr = `[${queryEmbedding.join(",")}]`;

    let sql = `
      SELECT source_type, source_id, metadata,
             1 - (embedding <=> $1::vector) AS similarity
      FROM search_embeddings
      WHERE 1 - (embedding <=> $1::vector) >= $2
    `;
    const params: unknown[] = [vectorStr, minSimilarity];

    if (sourceTypes && sourceTypes.length > 0) {
      sql += ` AND source_type = ANY($3)`;
      params.push(sourceTypes);
    }

    sql += ` ORDER BY similarity DESC LIMIT $${params.length + 1}`;
    params.push(limit);

    const result = await this.pool.query(sql, params);

    return result.rows.map((row) => ({
      sourceType: row.source_type as EmbeddingSourceType,
      sourceId: row.source_id,
      similarity: parseFloat(row.similarity),
      metadata: row.metadata ?? {},
    }));
  }

  /**
   * Delete embedding for a source entity.
   */
  async delete(sourceType: EmbeddingSourceType, sourceId: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM search_embeddings WHERE source_type = $1 AND source_id = $2`,
      [sourceType, sourceId],
    );
  }
}
