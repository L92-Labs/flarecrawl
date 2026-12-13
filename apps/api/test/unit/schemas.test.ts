import { describe, expect, it } from "vitest";
import { crawlRequestSchema, mapRequestSchema, scrapeRequestSchema, searchRequestSchema } from "@flarecrawl/shared";

describe("scrapeRequestSchema", () => {
  it("accepts a Firecrawl-shaped scrape body", () => {
    const parsed = scrapeRequestSchema.parse({
      url: "https://example.com/",
      formats: ["markdown", "html"],
      strategy: "auto",
    });
    expect(parsed.url).toBe("https://example.com/");
    expect(parsed.strategy).toBe("auto");
  });

  it("accepts object formats used by Firecrawl v2", () => {
    const parsed = scrapeRequestSchema.parse({
      url: "https://example.com/",
      formats: [{ type: "json", prompt: "Extract prices" }, "markdown"],
    });
    expect(parsed.formats?.[0]).toMatchObject({ type: "json" });
  });

  it("accepts Firecrawl v2 output formats and scrape options", () => {
    const parsed = scrapeRequestSchema.parse({
      url: "https://example.com/",
      formats: [
        "markdown",
        "product",
        "menu",
        { type: "question", question: "What is the price?" },
        { type: "highlights", prompt: "pricing" },
        { type: "screenshot", fullPage: true, viewport: { width: 390, height: 844 } },
      ],
      onlyMainContent: true,
      onlyCleanContent: true,
      lockdown: false,
      redactPII: true,
      parsers: [{ type: "pdf", mode: "fast", maxPages: 10 }],
      actions: [{ type: "click", selector: "#x", all: true }, { type: "pdf", format: "A4" }],
    });
    expect(parsed.formats?.map((item) => (typeof item === "string" ? item : item.type))).toEqual(
      expect.arrayContaining(["product", "menu", "question", "highlights", "screenshot"]),
    );
  });
});

describe("crawlRequestSchema", () => {
  it("caps limit at 10000", () => {
    expect(() =>
      crawlRequestSchema.parse({ url: "https://example.com", limit: 10001 }),
    ).toThrow();
  });

  it("accepts includePaths and sitemap", () => {
    const parsed = crawlRequestSchema.parse({
      url: "https://example.com",
      includePaths: ["blog/.*"],
      sitemap: "include",
    });
    expect(parsed.sitemap).toBe("include");
  });

  it("accepts crawlEntireDomain, regexOnFullURL, and prompt", () => {
    const parsed = crawlRequestSchema.parse({
      url: "https://example.com/docs",
      prompt: "docs only",
      crawlEntireDomain: true,
      regexOnFullURL: true,
    });
    expect(parsed.crawlEntireDomain).toBe(true);
    expect(parsed.regexOnFullURL).toBe(true);
  });
});

describe("mapRequestSchema", () => {
  it("accepts optional search", () => {
    const parsed = mapRequestSchema.parse({
      url: "https://example.com",
      search: "docs",
    });
    expect(parsed.search).toBe("docs");
  });
});

describe("searchRequestSchema", () => {
  it("accepts includeDomains, page, and object sources", () => {
    const parsed = searchRequestSchema.parse({
      query: "firecrawl",
      page: 2,
      includeDomains: ["docs.firecrawl.dev"],
      sources: [{ type: "web" }, { type: "news" }],
      highlights: true,
    });
    expect(parsed.page).toBe(2);
    expect(parsed.includeDomains).toEqual(["docs.firecrawl.dev"]);
  });
});
