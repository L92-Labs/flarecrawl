import { describe, expect, it } from "vitest";
import { contentScore, extractHighlights, extractPage, extractProduct, htmlToMarkdown } from "../../src/html";

const HTML = `<!doctype html>
<html>
  <head>
    <title>Docs</title>
    <meta name="description" content="Product docs">
  </head>
  <body>
    <h1>Hello</h1>
    <p>Readable paragraph about the product.</p>
    <a href="/guide">Guide</a>
    <script>window.__APP__=1</script>
  </body>
</html>`;

describe("html extract", () => {
  it("pulls title, description, markdown, and links", async () => {
    const page = await extractPage(HTML, "https://example.com/");
    expect(page.title).toBe("Docs");
    expect(page.description).toBe("Product docs");
    expect(page.markdown).toContain("Hello");
    expect(page.links).toContain("https://example.com/guide");
    expect(page.images).toEqual([]);
    expect(page.looksLikeSpa).toBe(false);
  });

  it("strips scripts from markdown", async () => {
    expect(await htmlToMarkdown(HTML)).not.toContain("window.__APP__");
  });

  it("scores spa shells low", async () => {
    const spa = await extractPage(
      `<div id="root"></div><noscript>enable js</noscript>`,
      "https://example.com/",
    );
    expect(spa.looksLikeSpa).toBe(true);
    expect(contentScore(spa, 200)).toBeLessThan(0.5);
  });

  it("extracts JSON-LD products and query highlights", async () => {
    const html = `<script type="application/ld+json">{"@type":"Product","name":"Widget","sku":"W1"}</script>`;
    expect((await extractProduct(html))?.name).toBe("Widget");
    expect(await extractHighlights("Alpha pricing is 10. Beta is unrelated.", "pricing")).toContain(
      "pricing",
    );
  });

  it("honors CSS include/exclude selectors", async () => {
    const { filterTags, extractAttributes } = await import("../../src/html");
    const html = `<div class="keep"><p id="x" data-id="1">A</p></div><nav class="chrome">N</nav>`;
    const kept = await filterTags(html, [".keep"], [".chrome"]);
    expect(kept).toContain("A");
    expect(kept).not.toContain("chrome");
    const attrs = await extractAttributes(html, [{ selector: "p#x", attribute: "data-id" }]);
    expect(attrs["p#x@data-id"]).toEqual(["1"]);
  });
});
