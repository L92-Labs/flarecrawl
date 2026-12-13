import { describe, expect, it } from "vitest";

const enabled = process.env.FLARECRAWL_E2E === "1";
const baseUrl = process.env.FLARECRAWL_API_URL ?? "http://127.0.0.1:8787";
const apiKey = process.env.FLARECRAWL_API_KEY ?? "";

describe.skipIf(!enabled)("e2e", () => {
  it("scrapes a public page", async () => {
    expect(apiKey.startsWith("fc-")).toBe(true);
    const res = await fetch(`${baseUrl}/v2/scrape`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        url: "https://example.com/",
        formats: ["markdown"],
        strategy: "fetch",
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { success: boolean; data: { markdown?: string } };
    expect(body.success).toBe(true);
    expect(body.data.markdown?.length).toBeGreaterThan(10);
  });
});
