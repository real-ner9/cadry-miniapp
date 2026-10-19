import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "test/**/*.test.ts"],
    setupFiles: ["./test/setup.ts"],
    // Integration tests talk to the running dev API (see test/api.test.ts)
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
