import { defineConfig } from "vitest/config";

// HTTP contract tests against the running dev API (go test covers the code itself)
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["./test/setup.ts"],
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
