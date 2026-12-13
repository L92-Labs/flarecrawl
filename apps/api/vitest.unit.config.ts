import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@firecrawl/anydoc-wasm/anydoc_wasm_bg.wasm": path.join(root, "test/stubs/anydoc.wasm.ts"),
      "@firecrawl/anydoc-wasm": path.join(root, "test/stubs/anydoc-wasm.ts"),
      "@flarecrawl/extract-wasm/flarecrawl_extract_wasm_bg.wasm": path.join(
        root,
        "test/stubs/extract.wasm.ts",
      ),
      "@flarecrawl/extract-wasm": path.join(root, "test/stubs/extract-wasm.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["test/unit/**/*.test.ts"],
  },
});
