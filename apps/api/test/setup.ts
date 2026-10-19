// Loads apps/api/.env so modules that validate env at import time (lib/env.ts,
// lib/s3.ts) work inside vitest the same way they do under tsx.
import "dotenv/config";
