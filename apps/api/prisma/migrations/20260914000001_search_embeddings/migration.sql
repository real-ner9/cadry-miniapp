-- pgvector store for semantic search (users + vacancies). Managed via raw
-- SQL in src/lib/embeddings/embeddingStore.ts, not through Prisma models.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE "search_embeddings" (
    "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text,
    "source_type" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "content_hash" TEXT NOT NULL,
    "embedding" vector(1536) NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "search_embeddings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "search_embeddings_source_type_source_id_key"
    ON "search_embeddings"("source_type", "source_id");

CREATE INDEX "search_embeddings_embedding_idx"
    ON "search_embeddings" USING hnsw ("embedding" vector_cosine_ops);
