/**
 * Live API e2e — hits a running Worker (wrangler dev or deployed).
 *
 *   pnpm dev:api   # terminal 1
 *   FLARECRAWL_E2E=1 FLARECRAWL_API_KEY=fc-... pnpm test:e2e
 */
import { describe, expect, it } from "vitest";

const enabled = process.env.FLARECRAWL_E2E === "1";
const baseUrl = process.env.FLARECRAWL_API_URL ?? "http://127.0.0.1:8787";
const apiKey = process.env.FLARECRAWL_API_KEY ?? "";

describe.skipIf(!enabled)("e2e live scrape", () => {
  it("scrapes example.com and prints markdown sample + latency", async () => {
    expect(apiKey.startsWith("fc-")).toBe(true);

    const body = {
      url: "https://example.com/",
      formats: ["markdown", "links", "metadata"],
      strategy: "fetch",
    };

    const start = performance.now();
    const res = await fetch(`${baseUrl}/v2/scrape`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    const elapsed = performance.now() - start;

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      success: boolean;
      data: {
        markdown?: string;
        links?: string[];
        metadata?: { title?: string; sourceURL?: string };
      };
    };
    expect(json.success).toBe(true);
    expect(json.data.markdown?.length).toBeGreaterThan(10);

    console.log("\n── live scrape (rust wasm path via API) ──");
    console.log(`  url:      ${body.url}`);
    console.log(`  latency:  ${elapsed.toFixed(0)} ms (full HTTP round-trip)`);
    console.log(`  title:    ${json.data.metadata?.title ?? "(none)"}`);
    console.log(`  links:    ${json.data.links?.length ?? 0}`);
    console.log(`  markdown: ${json.data.markdown?.slice(0, 320)?.replace(/\s+/g, " ")}…\n`);
  });
});
