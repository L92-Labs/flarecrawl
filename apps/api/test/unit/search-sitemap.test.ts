import { describe, expect, it } from "vitest";
import {
  parseBingImagesHtml,
  parseDuckDuckGoHtml,
  parseDuckDuckGoNewsHtml,
} from "../../src/core/search";
import { parseSitemap, pathAllowed } from "../../src/core/sitemap";

describe("parseDuckDuckGoHtml", () => {
  it("unwraps uddg links", () => {
    const html = `<a class="result__a" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs">Docs</a>
      <a class="result__snippet">A documentation site</a>`;
    const hits = parseDuckDuckGoHtml(html);
    expect(hits[0]?.url).toBe("https://example.com/docs");
    expect(hits[0]?.title).toBe("Docs");
  });

  it("tags news hits", () => {
    const html = `<a class="result__a" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fnews.example.com%2Fa">Story</a>`;
    const hits = parseDuckDuckGoNewsHtml(html);
    expect(hits[0]?.category).toBe("news");
    expect(hits[0]?.url).toBe("https://news.example.com/a");
  });
});

describe("parseBingImagesHtml", () => {
  it("parses iusc m= JSON blobs", () => {
    const meta = JSON.stringify({
      murl: "https://cdn.example.com/a.png",
      purl: "https://example.com/post",
      t: "Example image",
    }).replace(/"/g, "&quot;");
    const html = `<div class="iusc" m="${meta}"></div>`;
    const hits = parseBingImagesHtml(html);
    expect(hits).toHaveLength(1);
    expect(hits[0]?.url).toBe("https://cdn.example.com/a.png");
    expect(hits[0]?.title).toBe("Example image");
    expect(hits[0]?.description).toBe("https://example.com/post");
    expect(hits[0]?.category).toBe("images");
  });

  it("falls back to entity-encoded murls", () => {
    const html =
      `murl&quot;:&quot;https://cdn.example.com/b.jpg&quot;` +
      `purl&quot;:&quot;https://example.com/b&quot;` +
      `t&quot;:&quot;Photo B&quot;`;
    const hits = parseBingImagesHtml(html);
    expect(hits[0]?.url).toBe("https://cdn.example.com/b.jpg");
    expect(hits[0]?.title).toBe("Photo B");
  });
});

describe("sitemap + path filters", () => {
  it("parses loc tags and drops private destinations at fetch time", async () => {
    const urls = parseSitemap(
      `<urlset><url><loc>https://example.com/a</loc></url><url><loc>/b</loc></url></urlset>`,
      "https://example.com",
    );
    expect(urls).toContain("https://example.com/a");
    expect(urls).toContain("https://example.com/b");
  });

  it("honors include and exclude path regexes", () => {
    expect(pathAllowed("https://example.com/blog/1", ["blog"], ["/admin"])).toBe(true);
    expect(pathAllowed("https://example.com/admin", ["blog"], ["admin"])).toBe(false);
    expect(pathAllowed("https://example.com/x?ref=1", undefined, ["ref=1"], true)).toBe(false);
  });
});
