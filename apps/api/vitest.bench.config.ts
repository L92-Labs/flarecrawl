import { defineConfig } from "vitest/config";

/** Real WASM (no test stubs). Run with FLARECRAWL_BENCH=1. */
export default defineConfig({
  test: {
    environment: "node",
    include: ["test/bench/**/*.bench.ts"],
    testTimeout: 120_000,
    disableConsoleIntercept: true,
  },
});
