import "dotenv/config";
import pg from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { OpenAIEmbeddingProvider } from "../src/lib/embeddings/openaiProvider.js";
import { EmbeddingStore } from "../src/lib/embeddings/embeddingStore.js";

const apiKey = process.env.OPENAI_API_KEY;
if (!apiKey) {
  console.error("OPENAI_API_KEY is required to seed embeddings");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL!, max: 5 });
const db = new PrismaClient({ adapter: new PrismaPg(pool) });
const store = new EmbeddingStore(pool, new OpenAIEmbeddingProvider(apiKey));

async function main() {
  console.log("Seeding embeddings...");
  const start = Date.now();

  const users = await db.user.findMany({ where: { onboarded: true } });
  console.log(`Indexing ${users.length} users...`);
  for (const user of users) {
    await store.upsert("user", user.id, user, { name: user.name }).catch((err) =>
      console.error(`\nFailed to index user ${user.id}:`, err),
    );
    process.stdout.write(".");
  }

  const vacancies = await db.vacancy.findMany();
  console.log(`\nIndexing ${vacancies.length} vacancies...`);
  for (const vacancy of vacancies) {
    await store.upsert("vacancy", vacancy.id, vacancy).catch((err) =>
      console.error(`\nFailed to index vacancy ${vacancy.id}:`, err),
    );
    process.stdout.write(".");
  }

  const result = await pool.query("SELECT COUNT(*)::int as count FROM search_embeddings");
  console.log(`\nDone in ${((Date.now() - start) / 1000).toFixed(1)}s — total embeddings: ${result.rows[0].count}`);

  await db.$disconnect();
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
