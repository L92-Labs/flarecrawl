import path from "node:path";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

const MOCK_HTML = `<!doctype html>
<html>
  <head>
    <title>Example</title>
    <meta name="description" content="An example page">
  </head>
  <body>
    <h1>Hello</h1>
    <p>Plenty of readable content for the fetch renderer to score as high quality.</p>
    <a href="/about">About</a>
  </body>
</html>`;

const root = path.dirname(fileURLToPath(import.meta.url));
const migrations = await readD1Migrations(path.join(root, "migrations"));
const MOCK_PDF = readFileSync(path.join(root, "test/fixtures/tiny.pdf"));

export default defineConfig({
  resolve: {
    alias: {
      "@flarecrawl/extract-wasm/flarecrawl_extract_wasm_bg.wasm": path.join(
        root,
        "test/stubs/extract.wasm.ts",
      ),
      "@flarecrawl/extract-wasm": path.join(root, "test/stubs/extract-wasm.ts"),
    },
  },
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.test.jsonc" },
      miniflare: {
        bindings: { TEST_MIGRATIONS: migrations, ADMIN_TOKEN: "test-admin" },
        outboundService: (request: Request) => {
          const url = request.url;
          if (url.includes("duckduckgo")) {
            return new Response(
              `<a class="result__a" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fabout">About</a><div class="result__snippet">An example page</div>`,
              { status: 200, headers: { "content-type": "text/html" } },
            );
          }
          if (url.includes("sitemap.xml")) {
            return new Response(
              `<?xml version="1.0"?><urlset><url><loc>https://example.com/about</loc></url></urlset>`,
              { status: 200, headers: { "content-type": "application/xml" } },
            );
          }
          if (new URL(url).pathname.endsWith(".pdf")) {
            return new Response(MOCK_PDF, {
              status: 200,
              headers: { "content-type": "application/pdf" },
            });
          }
          return new Response(MOCK_HTML, {
            status: 200,
            headers: { "content-type": "text/html; charset=utf-8" },
          });
        },
      },
    }),
  ],
  test: {
    include: ["test/smoke/**/*.test.ts"],
    setupFiles: ["./test/smoke/apply-migrations.ts"],
  },
});
