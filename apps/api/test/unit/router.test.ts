import { describe, expect, it } from "vitest";
import type { AppEnv } from "../../src/config";
import { executeRender } from "../../src/renderers/router";

const RICH_HTML = `<!doctype html><html><head><title>Ok</title></head>
<body><h1>Welcome</h1><p>${"content ".repeat(40)}</p></body></html>`;

const SPA_HTML = `<html><body><div id="root"></div><noscript>js</noscript></body></html>`;

const emptyEnv = { CORS_ORIGINS: "" } as AppEnv;

function mockFetch(htmlByUrl: Record<string, string>): typeof fetch {
  return async (input) => {
    const url = String(input);
    const html = htmlByUrl[new URL(url).origin + "/"] ?? htmlByUrl[url] ?? "";
    return new Response(html, {
      status: 200,
      headers: { "content-type": "text/html" },
    });
  };
}

describe("executeRender", () => {
  it("uses fetch for strategy=fetch", async () => {
    const result = await executeRender(
      { url: "https://example.com/", formats: ["markdown"] },
      "fetch",
      emptyEnv,
      mockFetch({ "https://example.com/": RICH_HTML }),
    );
    expect(result.tier).toBe("fetch");
    expect(result.markdown).toContain("Welcome");
  });

  it("escalates auto when fetch returns an spa shell", async () => {
    const browser = {
      quickAction: async () =>
        new Response("# Escalated\n\n" + "paragraph ".repeat(40), { status: 200 }),
    };
    const result = await executeRender(
      { url: "https://example.com/", formats: ["markdown"] },
      "auto",
      { ...emptyEnv, BROWSER: browser as unknown as AppEnv["BROWSER"] },
      mockFetch({ "https://example.com/": SPA_HTML }),
    );
    expect(result.tier).toBe("kitesurf");
    expect(result.trace.some((step) => step.reason?.includes("escalating"))).toBe(true);
    expect(result.markdown).toContain("Escalated");
  });
});
