/// <reference types="@cloudflare/vitest-pool-workers/types" />
import { describe, expect, it } from "vitest";
import { env, SELF } from "cloudflare:test";
import { handleCrawlBatch } from "../../src/core/crawl";

const ADMIN = { Authorization: "Bearer test-admin" };

/** apps/api/test/fixtures/tiny.pdf — anydoc extracts "Hello from Flarecrawl". */
const TINY_PDF_B64 =
  "JVBERi0xLjQKJeLjz9MKMSAwIG9iajw8IC9UeXBlIC9DYXRhbG9nIC9QYWdlcyAyIDAgUiA+PmVuZG9iagoyIDAgb2JqPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj5lbmRvYmoKMyAwIG9iajw8IC9UeXBlIC9QYWdlIC9QYXJlbnQgMiAwIFIgL01lZGlhQm94IFswIDAgNjEyIDc5Ml0gL0NvbnRlbnRzIDQgMCBSIC9SZXNvdXJjZXMgPDwgL0ZvbnQgPDwgL0YxIDUgMCBSID4+ID4+ID4+ZW5kb2JqCjQgMCBvYmo8PCAvTGVuZ3RoIDUyID4+c3RyZWFtCkJUIC9GMSAyNCBUZiA3MiA3MjAgVGQgKEhlbGxvIGZyb20gRmxhcmVjcmF3bCkgVGogRVQKZW5kc3RyZWFtCmVuZG9iago1IDAgb2JqPDwgL1R5cGUgL0ZvbnQgL1N1YnR5cGUgL1R5cGUxIC9CYXNlRm9udCAvSGVsdmV0aWNhID4+ZW5kb2JqCnhyZWYKMCA2CjAwMDAwMDAwMDAgNjU1MzUgZiAKMDAwMDAwMDAxNSAwMDAwMCBuIAowMDAwMDAwMDYyIDAwMDAwIG4gCjAwMDAwMDAxMTcgMDAwMDAgbiAKMDAwMDAwMDI0MSAwMDAwMCBuIAowMDAwMDAwMzQxIDAwMDAwIG4gCnRyYWlsZXI8PCAvU2l6ZSA2IC9Sb290IDEgMCBSID4+CnN0YXJ0eHJlZgo0MDkKJSVFT0YK";

async function workerFetch(path: string, init?: RequestInit): Promise<Response> {
  return SELF.fetch(`https://flarecrawl.test${path}`, init);
}

async function mintKey(): Promise<string> {
  const res = await workerFetch("/admin/keys", {
    method: "POST",
    headers: { ...ADMIN, "content-type": "application/json" },
    body: JSON.stringify({ name: "smoke" }),
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as { key: string };
  expect(body.key.startsWith("fc-")).toBe(true);
  return body.key;
}

describe("smoke", () => {
  it("serves liveness", async () => {
    const res = await workerFetch("/healthz");
    expect(res.status).toBe(200);
  });

  it("serves OpenAPI and Swagger UI without an API key", async () => {
    const specRes = await workerFetch("/openapi.json");
    expect(specRes.status).toBe(200);
    const spec = (await specRes.json()) as {
      openapi: string;
      paths: Record<string, unknown>;
    };
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.paths["/v2/scrape"]).toBeTruthy();
    expect(spec.paths["/v2/parse"]).toBeTruthy();

    const docsRes = await workerFetch("/docs");
    expect(docsRes.status).toBe(200);
    expect(docsRes.headers.get("content-type")).toMatch(/text\/html/);
    const html = await docsRes.text();
    expect(html).toContain("swagger-ui");
    expect(html).toContain("/openapi.json");
  });

  it("rejects scrape without an api key", async () => {
    const res = await workerFetch("/v2/scrape", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "https://example.com/" }),
    });
    expect(res.status).toBe(401);
  });

  it("scrapes through the fetch tier", async () => {
    const key = await mintKey();
    const res = await workerFetch("/v2/scrape", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        url: "https://example.com/",
        formats: ["markdown", "links", "metadata"],
        strategy: "fetch",
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      data: { markdown?: string; metadata: { title: string | null } };
    };
    expect(body.success).toBe(true);
    expect(body.data.markdown).toContain("Hello");
    expect(body.data.metadata.title).toBe("Example");
  });

  it("starts a crawl and reports status after the queue handler runs", async () => {
    const key = await mintKey();
    const started = await workerFetch("/v2/crawl", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        url: "https://example.com/",
        limit: 1,
        maxDiscoveryDepth: 0,
        strategy: "fetch",
      }),
    });
    expect(started.status).toBe(200);
    const job = (await started.json()) as { id: string };
    await handleCrawlBatch(
      [{ jobId: job.id, url: "https://example.com/", depth: 0 }],
      env as unknown as Parameters<typeof handleCrawlBatch>[1],
    );
    const statusRes = await workerFetch(`/v2/crawl/${job.id}`, {
      headers: { authorization: `Bearer ${key}` },
    });
    expect(statusRes.status).toBe(200);
    const status = (await statusRes.json()) as {
      success: boolean;
      status: string;
      completed: number;
    };
    expect(status.success).toBe(true);
    expect(status.completed).toBeGreaterThanOrEqual(1);
    expect(["completed", "scraping"]).toContain(status.status);
  });

  it("hides crawl jobs from a different api key", async () => {
    const owner = await mintKey();
    const other = await mintKey();
    const started = await workerFetch("/v2/crawl", {
      method: "POST",
      headers: {
        authorization: `Bearer ${owner}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        url: "https://example.com/",
        limit: 1,
        maxDiscoveryDepth: 0,
        strategy: "fetch",
      }),
    });
    expect(started.status).toBe(200);
    const job = (await started.json()) as { id: string };
    const peek = await workerFetch(`/v2/crawl/${job.id}`, {
      headers: { authorization: `Bearer ${other}` },
    });
    expect(peek.status).toBe(404);
    const cancel = await workerFetch(`/v2/crawl/${job.id}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${other}` },
    });
    expect(cancel.status).toBe(404);
  });

  it("rejects scrape and webhook targets on private hosts", async () => {
    const key = await mintKey();
    const scrape = await workerFetch("/v2/scrape", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ url: "http://127.0.0.1/", strategy: "fetch" }),
    });
    expect(scrape.status).toBe(400);

    const crawl = await workerFetch("/v2/crawl", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        url: "https://example.com/",
        webhook: "http://169.254.169.254/hook",
      }),
    });
    expect(crawl.status).toBe(400);
  });

  it("searches, maps, and reports credit usage", async () => {
    const key = await mintKey();
    const auth = { authorization: `Bearer ${key}`, "content-type": "application/json" };
    const search = await workerFetch("/v2/search", {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ query: "example", limit: 3 }),
    });
    expect(search.status).toBe(200);
    const searchBody = (await search.json()) as { success: boolean; data: { web: { url: string }[] } };
    expect(searchBody.success).toBe(true);
    expect(searchBody.data.web.length).toBeGreaterThan(0);

    const mapped = await workerFetch("/v2/map", {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ url: "https://example.com/", sitemap: "skip" }),
    });
    expect(mapped.status).toBe(200);

    const credits = await workerFetch("/v2/team/credit-usage", { headers: auth });
    expect(credits.status).toBe(200);

    const batch = await workerFetch("/v2/batch/scrape", {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ urls: ["https://example.com/"], strategy: "fetch" }),
    });
    expect(batch.status).toBe(200);
    const job = (await batch.json()) as { id: string };
    await handleCrawlBatch([{ kind: "batch", jobId: job.id, url: "https://example.com/", depth: 0 }], env as never);
    const batchStatus = await workerFetch(`/v2/batch/scrape/${job.id}`, { headers: auth });
    expect(batchStatus.status).toBe(200);
  });

  it("parses a text PDF via anydoc wasm", async () => {
    const key = await mintKey();
    const res = await workerFetch("/v2/parse", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        file: { data: TINY_PDF_B64, mimeType: "application/pdf", filename: "tiny.pdf" },
        formats: ["markdown", "metadata"],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { success: boolean; data: { markdown?: string } };
    expect(body.success).toBe(true);
    expect(body.data.markdown).toContain("Hello from Flarecrawl");
  });

  it("scrapes a PDF URL through the fetch tier", async () => {
    const key = await mintKey();
    const res = await workerFetch("/v2/scrape", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        url: "https://example.com/tiny.pdf",
        formats: ["markdown", "metadata"],
        strategy: "fetch",
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      data: { markdown?: string; metadata: { contentType: string | null } };
    };
    expect(body.success).toBe(true);
    expect(body.data.markdown).toContain("Hello from Flarecrawl");
    expect(body.data.metadata.contentType).toContain("pdf");
  });

  it("parses csv via anydoc when mime or filename names the format", async () => {
    const key = await mintKey();
    const res = await workerFetch("/v2/parse", {
      method: "POST",
      headers: {
        authorization: `Bearer ${key}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        file: {
          data: "UXVhcnRlcixXaWRnZXRzClExLDEwCg==",
          mimeType: "text/csv",
          filename: "sheet.csv",
        },
        formats: ["markdown"],
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { success: boolean; data: { markdown?: string } };
    expect(body.success).toBe(true);
    expect(body.data.markdown).toContain("| Quarter | Widgets |");
  });
});
